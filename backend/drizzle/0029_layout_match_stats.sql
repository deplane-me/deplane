CREATE TABLE "layout_match_stats" (
	"data_source" text NOT NULL,
	"airport" text NOT NULL,
	"day" date NOT NULL,
	"field" text NOT NULL,
	"outcome" text NOT NULL,
	"shape" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "layout_match_stats_data_source_airport_day_field_outcome_shape_pk" PRIMARY KEY("data_source","airport","day","field","outcome","shape")
);
