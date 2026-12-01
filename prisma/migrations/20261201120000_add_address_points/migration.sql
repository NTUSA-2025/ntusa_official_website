-- Ground-floor address points for Taipei and New Taipei (government open data),
-- used to turn partner-merchant addresses into map coordinates.
CREATE TABLE "AddressPoint" (
    "districtCode" TEXT NOT NULL,
    "road" TEXT NOT NULL,
    "lane" TEXT NOT NULL DEFAULT '',
    "alley" TEXT NOT NULL DEFAULT '',
    "number" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,

    -- Road and number first, so one index serves lookups with or without a known district.
    CONSTRAINT "AddressPoint_pkey" PRIMARY KEY ("road","number","lane","alley","districtCode")
);

CREATE TABLE "AddressPointImport" (
    "countyCode" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "sourceUrl" TEXT NOT NULL,

    CONSTRAINT "AddressPointImport_pkey" PRIMARY KEY ("countyCode")
);
