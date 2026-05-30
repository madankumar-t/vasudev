# ---------------------------------------------------------------------------
# Server code artifact: zip server/ (source only) and upload. The instance
# downloads + extracts this on first boot (and on redeploy via SSM).
# ---------------------------------------------------------------------------
data "archive_file" "server" {
  type        = "zip"
  output_path = "${path.module}/.artifacts/server.zip"

  # NOTE: archive_file `excludes` only matches exact paths (no globs / dir trees),
  # so we explicitly select source files via local.server_files instead.
  dynamic "source" {
    for_each = toset(local.server_files)
    content {
      content  = file("${local.server_src_dir}/${source.value}")
      filename = source.value
    }
  }
}

# ---------------------------------------------------------------------------
# Backup + artifact bucket (private).
# ---------------------------------------------------------------------------
resource "aws_s3_bucket" "backups" {
  bucket = "${local.name_prefix}-backups-${random_id.suffix.hex}"
  # WARNING: force_destroy lets `terraform destroy` delete this bucket *and all
  # backups in it*. The deploy scripts' destroy action requires confirmation.
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "backups" {
  bucket                  = aws_s3_bucket.backups.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id

  rule {
    id     = "expire-old-backups"
    status = "Enabled"

    filter {
      prefix = "backups/"
    }

    expiration {
      days = var.backup_retention_days
    }

    noncurrent_version_expiration {
      noncurrent_days = var.backup_retention_days
    }
  }
}

resource "aws_s3_object" "server_artifact" {
  bucket = aws_s3_bucket.backups.id
  key    = local.artifact_key
  source = data.archive_file.server.output_path
  etag   = data.archive_file.server.output_md5
}
