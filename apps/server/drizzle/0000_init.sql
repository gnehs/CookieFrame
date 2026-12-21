CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`client_identifier` text NOT NULL,
	`reported_width` integer,
	`reported_height` integer,
	`dpr` real,
	`user_agent` text DEFAULT '' NOT NULL,
	`settings_json` text NOT NULL,
	`last_seen_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`device_id` text NOT NULL,
	`asset_id` text NOT NULL,
	`shown_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `history_device` ON `history` (`device_id`,`id`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text NOT NULL,
	`error` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_kind_key` ON `jobs` (`kind`,`key`);--> statement-breakpoint
CREATE INDEX `jobs_status` ON `jobs` (`status`);--> statement-breakpoint
CREATE TABLE `layouts` (
	`asset_id` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`theme` text NOT NULL,
	`layout_json` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`asset_id`, `width`, `height`, `theme`)
);
--> statement-breakpoint
CREATE TABLE `mattes` (
	`key` text PRIMARY KEY NOT NULL,
	`checksum` text NOT NULL,
	`edited` integer NOT NULL,
	`model_version` text NOT NULL,
	`path` text,
	`status` text NOT NULL,
	`error` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `photos` (
	`asset_id` text PRIMARY KEY NOT NULL,
	`account_url` text NOT NULL,
	`checksum` text NOT NULL,
	`is_favorite` integer DEFAULT false NOT NULL,
	`taken_at` integer,
	`screenshot` integer,
	`document` integer,
	`blur_score` real,
	`dhash` text,
	`burst_of` text,
	`manual` text,
	`depth_disabled` integer DEFAULT false NOT NULL,
	`analyzed_at` integer
);
--> statement-breakpoint
CREATE INDEX `photos_taken_at` ON `photos` (`account_url`,`taken_at`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`legacy_json` text NOT NULL,
	`cookieframe_json` text NOT NULL,
	`imported_from` text,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL
);
