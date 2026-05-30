variable "aws_region" {
  description = "AWS region to deploy into."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Short name used as a prefix for all resource names."
  type        = string
  default     = "cepm"

  validation {
    condition     = can(regex("^[a-z0-9-]{2,24}$", var.project_name))
    error_message = "project_name must be 2-24 chars: lowercase letters, numbers, hyphens."
  }
}

variable "environment" {
  description = "Environment name (e.g. prod, staging). Used in tags and resource names."
  type        = string
  default     = "prod"
}

variable "instance_type" {
  description = "EC2 instance type for the backend."
  type        = string
  default     = "t3.small"
}

variable "root_volume_gb" {
  description = "Size of the instance root EBS volume in GB (OS, app, SQLite DB, uploads)."
  type        = number
  default     = 20
}

variable "enable_ssh" {
  description = "Open port 22 for SSH. Off by default — manage with SSM Session Manager instead."
  type        = bool
  default     = false
}

variable "ssh_cidr" {
  description = "CIDR allowed to SSH when enable_ssh = true, e.g. \"203.0.113.4/32\"."
  type        = string
  default     = ""

  validation {
    condition     = var.ssh_cidr == "" || can(cidrhost(var.ssh_cidr, 0))
    error_message = "ssh_cidr must be empty or a valid CIDR like 203.0.113.4/32."
  }
}

variable "backup_retention_days" {
  description = "Days to keep nightly DB/uploads backups in S3 before lifecycle expiry."
  type        = number
  default     = 30
}

variable "tags" {
  description = "Extra tags to apply to all resources."
  type        = map(string)
  default     = {}
}
