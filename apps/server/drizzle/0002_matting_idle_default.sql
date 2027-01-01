-- Settings are stored whole, so the old default of 300 s was written down as if someone had chosen it.
UPDATE `settings`
SET `cookieframe_json` = json_set(`cookieframe_json`, '$.Matting.IdleUnloadSeconds', 10)
WHERE json_extract(`cookieframe_json`, '$.Matting.IdleUnloadSeconds') = 300;
