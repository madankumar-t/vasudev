variable "aws_region" {
  description = "AWS region to deploy into (must match the backend stack)."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Short name used as a prefix for all resource names (must match the backend stack)."
  type        = string
  default     = "cepm"

  validation {
    condition     = can(regex("^[a-z0-9-]{2,24}$", var.project_name))
    error_message = "project_name must be 2-24 chars: lowercase letters, numbers, hyphens."
  }
}

variable "environment" {
  description = "Environment name (must match the backend stack)."
  type        = string
  default     = "prod"
}

variable "cloudfront_price_class" {
  description = "CloudFront price class: PriceClass_100 (NA+EU), PriceClass_200, or PriceClass_All."
  type        = string
  default     = "PriceClass_100"
}

variable "backend_state_path" {
  description = "Path to the backend stack's local state file (relative to this module)."
  type        = string
  default     = "../backend/terraform.tfstate"
}

variable "tags" {
  description = "Extra tags to apply to all resources."
  type        = map(string)
  default     = {}
}
