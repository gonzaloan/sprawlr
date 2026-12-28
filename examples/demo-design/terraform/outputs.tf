output "orders_api_url" {
  description = "The URL of orders-api"
  value       = awscc_apigatewayv2_api.orders_api.api_endpoint
}

output "create_order_name" {
  description = "The name AWS gave create-order"
  value       = awscc_lambda_function.create_order.function_name
}

output "price_order_name" {
  description = "The name AWS gave price-order"
  value       = awscc_lambda_function.price_order.function_name
}

output "orders_name" {
  description = "The name AWS gave orders"
  value       = awscc_dynamodb_table.orders.table_name
}

output "receipts_name" {
  description = "The name AWS gave receipts"
  value       = awscc_s3_bucket.receipts.bucket_name
}

output "send_email_name" {
  description = "The name AWS gave send-email"
  value       = awscc_lambda_function.send_email.function_name
}

output "audit_name" {
  description = "The name AWS gave audit"
  value       = awscc_lambda_function.audit.function_name
}
