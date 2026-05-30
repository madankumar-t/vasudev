data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

# Latest Amazon Linux 2023 x86_64 AMI, resolved per-region via the public SSM parameter.
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

locals {
  name_prefix = "${var.project_name}-${var.environment}"

  # Repo's server/ directory (this stack lives in <repo>/infra/backend).
  server_src_dir = "${path.module}/../../server"

  # Source files to package for the instance: everything under server/ except
  # installed deps, local data, and secrets (the instance runs npm install itself).
  server_files = [
    for f in fileset(local.server_src_dir, "**") : f
    if !startswith(f, "node_modules/")
    && !startswith(f, "database/")
    && !startswith(f, "uploads/")
    && f != ".env"
    && f != ".env.example"
  ]

  # Fixed key (content change detected via etag) so redeploys always pull the
  # same path and old artifacts don't accumulate.
  artifact_key = "artifacts/server.zip"
}
