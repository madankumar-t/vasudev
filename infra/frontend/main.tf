locals {
  name_prefix = "${var.project_name}-${var.environment}"
}

# Unique suffix so the globally-scoped frontend bucket name doesn't collide.
resource "random_id" "suffix" {
  byte_length = 4
}

# Read the backend stack's outputs (its public DNS + the shared origin secret)
# so CloudFront can route /api and /uploads to it. Requires the backend stack
# to have been applied first.
data "terraform_remote_state" "backend" {
  backend = "local"
  config = {
    path = "${path.module}/${var.backend_state_path}"
  }
}

locals {
  backend_origin_domain = data.terraform_remote_state.backend.outputs.backend_public_dns
  backend_origin_secret = data.terraform_remote_state.backend.outputs.origin_secret
}
