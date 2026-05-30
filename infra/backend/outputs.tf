output "instance_id" {
  description = "Backend EC2 instance ID (aws ssm start-session --target <id>)."
  value       = aws_instance.backend.id
}

output "instance_public_ip" {
  description = "Backend Elastic IP."
  value       = aws_eip.backend.public_ip
}

output "backend_public_dns" {
  description = "Backend public DNS name — consumed by the frontend stack as the CloudFront origin."
  value       = aws_eip.backend.public_dns
}

output "origin_secret" {
  description = "Shared CloudFront -> origin secret — consumed by the frontend stack."
  value       = random_password.origin.result
  sensitive   = true
}

output "backup_bucket" {
  description = "S3 bucket for the server artifact and nightly backups."
  value       = aws_s3_bucket.backups.id
}

output "artifact_s3_uri" {
  description = "S3 location of the server code artifact (used by the redeploy step)."
  value       = "s3://${aws_s3_bucket.backups.id}/${local.artifact_key}"
}
