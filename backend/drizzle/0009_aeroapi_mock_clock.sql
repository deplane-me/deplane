CREATE TABLE "aeroapi_mock"."clock" (
	"world" text PRIMARY KEY NOT NULL,
	"anchor_real" timestamp with time zone NOT NULL,
	"anchor_world" timestamp with time zone NOT NULL,
	"speed" double precision NOT NULL
);
