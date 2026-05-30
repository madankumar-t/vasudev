output "app_url" {
  description = "Open this in a browser — the deployed application."
  value       = "https://${aws_cloudfront_distribution.this.domain_name}"
}

output "cloudfront_domain" {
  description = "CloudFront distribution domain name."
  value       = aws_cloudfront_distribution.this.domain_name
}

output "cloudfront_distribution_id" {
  description = "CloudFront distribution ID (used for cache invalidations)."
  value       = aws_cloudfront_distribution.this.id
}

output "frontend_bucket" {
  description = "S3 bucket holding the built React app."
  value       = aws_s3_bucket.frontend.id
}
