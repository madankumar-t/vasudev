# Unique suffix so the globally-scoped backups bucket name doesn't collide.
resource "random_id" "suffix" {
  byte_length = 4
}

# JWT signing secret for the app (replaces the insecure dev fallback in config.js).
resource "random_password" "jwt" {
  length  = 64
  special = false
}

# Shared secret CloudFront sends to the origin; nginx rejects requests without it.
# Exposed as a (sensitive) output so the frontend stack can configure CloudFront.
resource "random_password" "origin" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "jwt" {
  name        = "/${local.name_prefix}/jwt-secret"
  description = "JWT signing secret for ${local.name_prefix}"
  type        = "SecureString"
  value       = random_password.jwt.result
}

resource "aws_ssm_parameter" "origin" {
  name        = "/${local.name_prefix}/origin-secret"
  description = "CloudFront -> origin shared secret for ${local.name_prefix}"
  type        = "SecureString"
  value       = random_password.origin.result
}
