package service

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
)

type ImageTaskThumbnailKeys struct {
	Small string `json:"small,omitempty"`
	Large string `json:"large,omitempty"`
}

type ImageTaskConsole struct {
	ImageTask
	ThumbnailURLs     []string `json:"thumbnail_urls"`
	ThumbnailPending  bool     `json:"thumbnail_pending,omitempty"`
	DownloadAvailable bool     `json:"download_available"`
}

type ImageTaskConsoleList struct {
	Object  string              `json:"object"`
	Data    []*ImageTaskConsole `json:"data"`
	HasMore bool                `json:"has_more"`
}

func (s *ImageTaskService) ListConsole(ctx context.Context, owner ImageTaskOwner, filter ImageTaskHistoryFilter) (*ImageTaskConsoleList, error) {
	if s == nil || s.history == nil {
		return nil, ErrImageTaskUnavailable
	}
	records, hasMore, err := s.history.ListConsole(ctx, owner, normalizeImageTaskHistoryFilter(filter))
	if err != nil {
		return nil, ErrImageTaskUnavailable.WithCause(err)
	}
	data := make([]*ImageTaskConsole, 0, len(records))
	for _, record := range records {
		task := s.consoleTask(ctx, record, true)
		if record.Status == ImageTaskStatusProcessing {
			// Cache lookup is needed only for an unfinished history row.
			task.ExecutionStatus = "unconfirmed"
			if s.store != nil {
				if live, err := s.store.Get(ctx, record.ID); err == nil && owner.Matches(live) {
					task.ExecutionStatus = ""
				}
			}
		}
		data = append(data, task)
	}
	return &ImageTaskConsoleList{Object: "list", Data: data, HasMore: hasMore}, nil
}

func (s *ImageTaskService) GetConsole(ctx context.Context, owner ImageTaskOwner, id string, small bool) (*ImageTaskConsole, error) {
	if s == nil || s.history == nil {
		return nil, ErrImageTaskUnavailable
	}
	id = strings.TrimSpace(id)
	record, historyErr := s.history.GetConsole(ctx, owner, id)
	if historyErr == nil && owner.Matches(record) && record.Status != ImageTaskStatusProcessing {
		return s.consoleTask(ctx, record, small), nil
	}
	if s.store != nil {
		if live, err := s.store.Get(ctx, id); err == nil && owner.Matches(live) {
			// Prefer the live terminal state if history compensation is pending.
			return s.consoleTask(ctx, live, small), nil
		}
	}
	if historyErr == nil && owner.Matches(record) {
		task := s.consoleTask(ctx, record, small)
		task.ExecutionStatus = "unconfirmed"
		task.ExpiresAt = 0
		return task, nil
	}
	if historyErr == nil || errors.Is(historyErr, ErrImageTaskNotFound) {
		return nil, ErrImageTaskNotFound
	}
	return nil, ErrImageTaskUnavailable.WithCause(historyErr)
}

func (s *ImageTaskService) consoleTask(ctx context.Context, record *ImageTaskRecord, small bool) *ImageTaskConsole {
	metadata := *record
	metadata.Result = nil
	metadata.Error = imageTaskConsoleError(record)
	task := &ImageTaskConsole{
		ImageTask:     *imageTaskToPublic(&metadata),
		ThumbnailURLs: []string{},
	}
	task.ArchiveStatus, task.ReadStatus = "unarchived", "unarchived"
	if len(record.StorageKeys) == 0 {
		return task
	}
	task.ArchiveStatus, task.ReadStatus = "incomplete", "incomplete"
	if !hasImageTaskArchiveKeys(record) {
		return task
	}
	task.DownloadAvailable = true
	if record.HistoryPersisted {
		task.ArchiveStatus = "archived"
	} else {
		task.ArchiveStatus = "unarchived"
	}
	task.ReadStatus = "thumbnail_unavailable"
	task.ThumbnailPending = record.ThumbnailPending || !record.HistoryPersisted
	task.ThumbnailURLs = make([]string, len(record.StorageKeys))
	if len(record.Thumbnails) == 0 {
		return task
	}
	uploader, _ := s.current()
	if uploader == nil {
		task.ReadStatus = "storage_unavailable"
		return task
	}
	signed := 0
	for index, variant := range record.Thumbnails {
		if index >= len(task.ThumbnailURLs) {
			break
		}
		key := variant.Large
		if small {
			key = variant.Small
		}
		if key == "" {
			continue
		}
		url, err := uploader.SignStoredTaskImage(ctx, key)
		if err != nil || url == "" {
			task.ReadStatus = "storage_unavailable"
			continue
		}
		task.ThumbnailURLs[index] = url
		signed++
	}
	if signed == len(task.ThumbnailURLs) {
		task.ReadStatus = "readable"
		task.ThumbnailPending = false
	}
	return task
}

func hasImageTaskArchiveKeys(task *ImageTaskRecord) bool {
	if task.Status != ImageTaskStatusCompleted || task.ActualImages <= 0 || len(task.StorageKeys) != task.ActualImages {
		return false
	}
	for _, key := range task.StorageKeys {
		if strings.TrimSpace(key) == "" {
			return false
		}
	}
	return true
}

func imageTaskConsoleError(record *ImageTaskRecord) json.RawMessage {
	if record.Status != ImageTaskStatusFailed {
		return nil
	}
	var detail struct {
		Message string `json:"message,omitempty"`
		Type    string `json:"type,omitempty"`
		Code    string `json:"code,omitempty"`
	}
	if json.Unmarshal(record.Error, &detail) != nil {
		return nil
	}
	detail.Message = truncateImageTaskText(detail.Message, 1024)
	detail.Type = truncateImageTaskText(detail.Type, 128)
	detail.Code = truncateImageTaskText(detail.Code, 128)
	data, _ := json.Marshal(detail)
	return data
}
