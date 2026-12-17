output "orders_api_url" {
  description = "The URL of orders-api"
  value       = awscc_apigatewayv2_api.orders_api.api_endpoint
}
