ALTER TABLE channel_monitors
    ADD COLUMN IF NOT EXISTS daily_window varchar(11) NOT NULL DEFAULT ''
    CHECK (daily_window = '' OR (
        daily_window ~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$'
        AND left(daily_window, 5) <> right(daily_window, 5)
    ));
