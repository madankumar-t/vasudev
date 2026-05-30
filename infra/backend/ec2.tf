# Deploy into the account's default VPC / a default (public) subnet to keep
# inputs minimal. Override here if you run a custom network.
data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# AWS-managed prefix list of CloudFront's origin-facing IP ranges.
data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

resource "aws_security_group" "backend" {
  name        = "${local.name_prefix}-backend"
  description = "CEPM backend: HTTP from CloudFront only; optional SSH."
  vpc_id      = data.aws_vpc.default.id

  tags = { Name = "${local.name_prefix}-backend" }
}

resource "aws_security_group_rule" "egress_all" {
  type              = "egress"
  security_group_id = aws_security_group.backend.id
  description       = "All outbound"
  from_port         = 0
  to_port           = 0
  protocol          = "-1"
  cidr_blocks       = ["0.0.0.0/0"]
}

# Port 80 reachable only from CloudFront's edge IP ranges.
resource "aws_security_group_rule" "http_from_cloudfront" {
  type              = "ingress"
  security_group_id = aws_security_group.backend.id
  description       = "HTTP from CloudFront origin-facing ranges"
  from_port         = 80
  to_port           = 80
  protocol          = "tcp"
  prefix_list_ids   = [data.aws_ec2_managed_prefix_list.cloudfront.id]
}

# Optional SSH, locked to a single admin CIDR.
resource "aws_security_group_rule" "ssh" {
  count             = var.enable_ssh && var.ssh_cidr != "" ? 1 : 0
  type              = "ingress"
  security_group_id = aws_security_group.backend.id
  description       = "SSH from admin"
  from_port         = 22
  to_port           = 22
  protocol          = "tcp"
  cidr_blocks       = [var.ssh_cidr]
}

resource "aws_instance" "backend" {
  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = var.instance_type
  subnet_id              = element(data.aws_subnets.default.ids, 0)
  vpc_security_group_ids = [aws_security_group.backend.id]
  iam_instance_profile   = aws_iam_instance_profile.instance.name

  associate_public_ip_address = true

  metadata_options {
    http_tokens   = "required" # IMDSv2 only
    http_endpoint = "enabled"
  }

  root_block_device {
    volume_size = var.root_volume_gb
    volume_type = "gp3"
    encrypted   = true
  }

  user_data = templatefile("${path.module}/user_data.sh.tftpl", {
    aws_region      = var.aws_region
    artifact_bucket = aws_s3_bucket.backups.id
    artifact_key    = local.artifact_key
    backup_bucket   = aws_s3_bucket.backups.id
    jwt_param       = aws_ssm_parameter.jwt.name
    origin_param    = aws_ssm_parameter.origin.name
  })

  # NOTE: user_data runs only on first boot. We deliberately do NOT set
  # user_data_replace_on_change — editing the template or app code must not
  # destroy the instance (that would wipe the local SQLite DB + uploads).
  # Use the redeploy path (deploy.* redeploy-backend) for code updates.

  tags = { Name = "${local.name_prefix}-backend" }

  depends_on = [
    aws_s3_object.server_artifact,
    aws_ssm_parameter.jwt,
    aws_ssm_parameter.origin,
    aws_iam_role_policy.instance,
    aws_iam_role_policy_attachment.ssm_core,
  ]
}

resource "aws_eip" "backend" {
  instance = aws_instance.backend.id
  domain   = "vpc"
  tags     = { Name = "${local.name_prefix}-backend" }
}
