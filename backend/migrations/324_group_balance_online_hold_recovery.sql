CREATE INDEX idx_group_balance_reservations_online_idle
    ON group_balance_reservations (updated_at)
    WHERE status = 'reserved' AND left(request_id, 17) <> 'batch_image_hold:';
