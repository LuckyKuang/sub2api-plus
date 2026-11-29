//go:build unit || !integration

package service

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestImageTaskThumbnailsPreserveDimensionsAndTransparency(t *testing.T) {
	for _, tc := range []struct {
		name        string
		original    image.Point
		small       image.Point
		large       image.Point
		transparent bool
	}{
		{"landscape", image.Pt(2048, 1024), image.Pt(256, 128), image.Pt(1024, 512), false},
		{"portrait", image.Pt(1024, 2048), image.Pt(128, 256), image.Pt(512, 1024), true},
		{"long", image.Pt(8, 2048), image.Pt(1, 256), image.Pt(4, 1024), false},
		{"smaller", image.Pt(24, 18), image.Pt(24, 18), image.Pt(24, 18), true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			source := image.NewNRGBA(image.Rectangle{Max: tc.original})
			if !tc.transparent {
				for i := 3; i < len(source.Pix); i += 4 {
					source.Pix[i] = 255
				}
			}
			source.SetNRGBA(0, 0, color.NRGBA{B: 255, A: 255})
			var data bytes.Buffer
			require.NoError(t, png.Encode(&data, source))
			const original = "original/task-0.png"
			storage := &imageTaskDownloadStorage{objects: map[string][]byte{original: data.Bytes()}}
			uploader := NewImageResultUploader(storage, "new-prefix", true, 0, nil)
			var keys ImageTaskThumbnailKeys
			require.NoError(t, uploader.storeTaskThumbnails(context.Background(), original, &keys))
			extension, format := ".jpg", "jpeg"
			if tc.transparent {
				extension, format = ".png", "png"
			}
			require.Equal(t, original+".thumbnail-v1-256"+extension, keys.Small)
			require.Equal(t, original+".thumbnail-v1-1024"+extension, keys.Large)
			for key, want := range map[string]image.Point{keys.Small: tc.small, keys.Large: tc.large} {
				preview, gotFormat, err := image.Decode(bytes.NewReader(storage.objects[key]))
				require.NoError(t, err)
				require.Equal(t, format, gotFormat)
				require.Equal(t, want, preview.Bounds().Size())
				if tc.transparent {
					_, _, _, alpha := preview.At(want.X/2, want.Y/2).RGBA()
					require.Zero(t, alpha)
				}
			}
			require.Equal(t, data.Bytes(), storage.objects[original])
		})
	}
}

type thumbnailJobTestRepo struct {
	job   *ImageTaskThumbnailJob
	retry []bool
}

func (r *thumbnailJobTestRepo) ClaimThumbnailJob(context.Context) (*ImageTaskThumbnailJob, error) {
	return r.job, nil
}

func (r *thumbnailJobTestRepo) FinishThumbnailJob(_ context.Context, _ *ImageTaskThumbnailJob, retry bool) error {
	r.retry = append(r.retry, retry)
	return nil
}

type thumbnailJobTestStorage struct {
	imageTaskDownloadStorage
	failedKey string
	puts      []string
}

func (s *thumbnailJobTestStorage) Save(ctx context.Context, key, contentType string, data []byte) (string, error) {
	s.puts = append(s.puts, key)
	if key == s.failedKey {
		return "", errors.New("put failed")
	}
	return s.imageTaskDownloadStorage.Save(ctx, key, contentType, data)
}

func TestImageTaskThumbnailWorkerResumesPartialWritesAndSkipsUnsupportedImages(t *testing.T) {
	const original = "original/task-0.png"
	const invalid = "original/task-1.png"
	const small = original + ".thumbnail-v1-256.jpg"
	const large = original + ".thumbnail-v1-1024.jpg"
	var source bytes.Buffer
	opaque := image.NewRGBA(image.Rect(0, 0, 1, 1))
	opaque.Set(0, 0, color.White)
	require.NoError(t, png.Encode(&source, opaque))
	storage := &thumbnailJobTestStorage{failedKey: large}
	storage.objects = map[string][]byte{original: source.Bytes(), invalid: []byte("not an image")}
	repo := &thumbnailJobTestRepo{job: &ImageTaskThumbnailJob{
		Task: ImageTaskRecord{ID: "task", Status: ImageTaskStatusCompleted, ActualImages: 2, StorageKeys: []string{original, invalid}},
	}}
	svc := NewImageTaskServiceWithUploader(nil, NewImageResultUploader(storage, "", false, 0, nil), time.Hour, time.Minute)
	require.NoError(t, svc.runThumbnailJob(context.Background(), repo))
	require.Equal(t, []ImageTaskThumbnailKeys{{Small: small}, {}}, repo.job.Task.Thumbnails)
	require.Equal(t, []bool{true}, repo.retry)
	storage.failedKey = ""
	require.NoError(t, svc.runThumbnailJob(context.Background(), repo))
	require.Equal(t, []ImageTaskThumbnailKeys{{Small: small, Large: large}, {}}, repo.job.Task.Thumbnails)
	require.Equal(t, []bool{true, false}, repo.retry)
	require.Equal(t, []string{small, large, large}, storage.puts)
}

func TestImageTaskThumbnailSourceByteLimit(t *testing.T) {
	const original = "original/task-0.png"
	storage := &imageTaskDownloadStorage{objects: map[string][]byte{original: pngBytes}}
	uploader := NewImageResultUploader(storage, "", false, 12, nil)
	_, err := uploader.decodeTaskThumbnailSource(context.Background(), original)
	require.ErrorIs(t, err, errImageTaskThumbnailUnsupported)
}
