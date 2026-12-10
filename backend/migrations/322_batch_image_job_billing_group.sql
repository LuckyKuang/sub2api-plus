-- 批量生图任务在建单时记录已解析的计费归属分组：冻结、捕获与释放都按该组的
-- 分组余额处理。升级前已建单的任务保持 NULL，并沿用原通用余额冻结语义。
ALTER TABLE batch_image_jobs ADD COLUMN IF NOT EXISTS group_id BIGINT;
