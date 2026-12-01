const { S3Client } = require('@aws-sdk/client-s3');
const env = require('../helpers/env');

// Media (event photos/videos) bucket client — wired up now so the upload phase
// can require it; nothing in the auth flow touches S3 yet.
module.exports = new S3Client({
    region: env.s3BucketRegion(),
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    },
    // AWS SDK ≥ 3.729 adds a CRC32 checksum to every request by default — on presigned PUT /
    // UploadPart URLs that is the checksum of an EMPTY body (x-amz-checksum-crc32=AAAAAA==), so S3
    // rejects every real upload once the bytes arrive. Clients upload directly with presigned URLs,
    // so only add checksums when an operation requires them.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: {
        requestTimeout: 10000
    }
});
