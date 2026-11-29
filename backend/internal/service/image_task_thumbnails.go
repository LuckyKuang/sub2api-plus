package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"go.uber.org/zap"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const (
	imageTaskSmallThumbnail   = 256
	imageTaskLargeThumbnail   = 1024
	imageTaskThumbnailPixels  = 32_000_000
	imageTaskThumbnailPeriod  = 2 * time.Second
	imageTaskThumbnailTimeout = 45 * time.Second
)

type ImageTaskThumbnailJob struct {
	Task       ImageTaskRecord
	LeaseUntil time.Time
}

type ImageTaskThumbnailRepository interface {
	ClaimThumbnailJob(context.Context) (*ImageTaskThumbnailJob, error)
	FinishThumbnailJob(context.Context, *ImageTaskThumbnailJob, bool) error
}

// StartThumbnailWorker runs one task at a time, independently of image
// generation and its history compensation. PostgreSQL fences concurrent workers.
func (s *ImageTaskService) StartThumbnailWorker() {
	if s.thumbnailCancel != nil {
		return
	}
	repo, ok := s.history.(ImageTaskThumbnailRepository)
	if !ok {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.thumbnailCancel = cancel
	s.thumbnailDone = make(chan struct{})
	go func() {
		defer close(s.thumbnailDone)
		for {
			if err := s.runThumbnailJob(ctx, repo); err != nil && ctx.Err() == nil {
				logger.L().Warn("image_task.thumbnail_job_failed", zap.Error(err))
			}
			timer := time.NewTimer(imageTaskThumbnailPeriod)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
		}
	}()
}

func (s *ImageTaskService) StopThumbnailWorker() {
	if s.thumbnailCancel != nil {
		s.thumbnailCancel()
		<-s.thumbnailDone
	}
}

func (s *ImageTaskService) runThumbnailJob(ctx context.Context, repo ImageTaskThumbnailRepository) error {
	uploader, _ := s.current()
	if uploader == nil {
		return nil
	}
	claimCtx, cancelClaim := context.WithTimeout(ctx, 5*time.Second)
	job, err := repo.ClaimThumbnailJob(claimCtx)
	cancelClaim()
	if err != nil || job == nil {
		return err
	}

	workCtx, cancelWork := context.WithTimeout(ctx, imageTaskThumbnailTimeout)
	retry := false
	if hasImageTaskArchiveKeys(&job.Task) && len(job.Task.StorageKeys) <= maxImageTaskZipImages {
		variants := make([]ImageTaskThumbnailKeys, len(job.Task.StorageKeys))
		copy(variants, job.Task.Thumbnails)
		for index, key := range job.Task.StorageKeys {
			if workCtx.Err() != nil {
				retry = true
				break
			}
			if err := uploader.storeTaskThumbnails(workCtx, key, &variants[index]); err != nil {
				retry = true
				logger.L().Warn("image_task.thumbnail_write_failed", zap.String("task_id", job.Task.ID), zap.Int("image_index", index), zap.Error(err))
			}
		}
		job.Task.Thumbnails = variants
	}
	cancelWork()

	saveCtx, cancelSave := context.WithTimeout(ctx, 5*time.Second)
	defer cancelSave()
	return repo.FinishThumbnailJob(saveCtx, job, retry)
}

var errImageTaskThumbnailUnsupported = errors.New("image cannot be decoded within thumbnail limits")

func (u *ImageResultUploader) storeTaskThumbnails(ctx context.Context, key string, variants *ImageTaskThumbnailKeys) error {
	if variants.Small != "" && variants.Large != "" {
		return nil
	}
	source, err := u.decodeTaskThumbnailSource(ctx, key)
	if errors.Is(err, errImageTaskThumbnailUnsupported) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, variant := range []struct {
		size      int
		storedKey *string
	}{
		{imageTaskSmallThumbnail, &variants.Small},
		{imageTaskLargeThumbnail, &variants.Large},
	} {
		if *variant.storedKey != "" {
			continue
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		data, mime, suffix, err := encodeTaskThumbnail(source, variant.size)
		if err != nil {
			return err
		}
		thumbKey := fmt.Sprintf("%s.thumbnail-v1-%d%s", key, variant.size, suffix)
		if _, err := u.storage.Save(ctx, thumbKey, mime, data); err != nil {
			return err
		}
		*variant.storedKey = thumbKey
	}
	return nil
}

func (u *ImageResultUploader) decodeTaskThumbnailSource(ctx context.Context, key string) (image.Image, error) {
	if imageExtensionFromObjectKey(key) == "" {
		return nil, errImageTaskThumbnailUnsupported
	}
	object, _, err := u.OpenStoredTaskImage(ctx, key)
	if err != nil {
		return nil, err
	}
	defer func() { _ = object.Body.Close() }()
	limit := min(u.maxDownloadBytes, defaultImageMaxDownloadBytes)
	if object.Size > limit {
		return nil, errImageTaskThumbnailUnsupported
	}
	data, err := io.ReadAll(io.LimitReader(object.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, errImageTaskThumbnailUnsupported
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width > imageTaskThumbnailPixels/config.Height {
		return nil, errImageTaskThumbnailUnsupported
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil || source.Bounds().Dx() != config.Width || source.Bounds().Dy() != config.Height {
		return nil, errImageTaskThumbnailUnsupported
	}
	return source, nil
}

func encodeTaskThumbnail(source image.Image, maxEdge int) ([]byte, string, string, error) {
	width, height := source.Bounds().Dx(), source.Bounds().Dy()
	if longest := max(width, height); longest > maxEdge {
		// Round to the nearest pixel and keep very thin images at least one pixel wide.
		width = max(1, (width*maxEdge+longest/2)/longest)
		height = max(1, (height*maxEdge+longest/2)/longest)
	}
	target := image.NewNRGBA(image.Rect(0, 0, width, height))
	draw.ApproxBiLinear.Scale(target, target.Bounds(), source, source.Bounds(), draw.Src, nil)
	var encoded bytes.Buffer
	if target.Opaque() {
		err := jpeg.Encode(&encoded, target, &jpeg.Options{Quality: 82})
		return encoded.Bytes(), "image/jpeg", ".jpg", err
	}
	err := png.Encode(&encoded, target)
	return encoded.Bytes(), "image/png", ".png", err
}
