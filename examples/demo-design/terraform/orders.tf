# orders: written by sprawlr from a design.

resource "awscc_apigatewayv2_api" "orders_api" {
  name          = "orders-api"
  protocol_type = "HTTP"
  tags = {
    "Name"    = "orders-api"
    "service" = "orders"
  }
  target = awscc_lambda_function.create_order.arn
}

resource "awscc_iam_role" "create_order_role" {
  assume_role_policy_document = jsonencode({
    "Statement" = [
      {
        "Action" = "sts:AssumeRole"
        "Effect" = "Allow"
        "Principal" = {
          "Service" = "lambda.amazonaws.com"
        }
      },
    ]
    "Version" = "2012-10-17"
  })
  managed_policy_arns = ["arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"]
  policies = [
    {
      policy_document = jsonencode({
        "Statement" = [
          {
            "Action"   = ["lambda:InvokeFunction"]
            "Effect"   = "Allow"
            "Resource" = awscc_lambda_function.price_order.arn
          },
          {
            "Action"   = ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"]
            "Effect"   = "Allow"
            "Resource" = awscc_dynamodb_table.orders.arn
          },
          {
            "Action"   = ["s3:PutObject", "s3:DeleteObject"]
            "Effect"   = "Allow"
            "Resource" = "${awscc_s3_bucket.receipts.arn}/*"
          },
          {
            "Action"   = ["sns:Publish"]
            "Effect"   = "Allow"
            "Resource" = awscc_sns_topic.order_events.topic_arn
          },
          {
            "Action"   = ["events:PutEvents"]
            "Effect"   = "Allow"
            "Resource" = awscc_events_event_bus.orders_bus.arn
          },
        ]
        "Version" = "2012-10-17"
      })
      policy_name = "create-order-access"
    },
  ]
}

resource "awscc_lambda_function" "create_order" {
  code = {
    s3_bucket = aws_s3_object.create_order.bucket
    s3_key    = aws_s3_object.create_order.key
  }
  environment = {
    variables = {
      "EVENT_SOURCE"           = "create-order"
      "ORDERS_BUS"             = awscc_events_event_bus.orders_bus.name
      "ORDERS_TABLE"           = awscc_dynamodb_table.orders.table_name
      "ORDER_EVENTS_TOPIC_ARN" = awscc_sns_topic.order_events.topic_arn
      "PRICE_ORDER_FUNCTION"   = awscc_lambda_function.price_order.function_name
      "RECEIPTS_BUCKET"        = awscc_s3_bucket.receipts.bucket_name
    }
  }
  handler     = "index.handler"
  memory_size = 128
  role        = awscc_iam_role.create_order_role.arn
  runtime     = "nodejs24.x"
  tags = [
    {
      key   = "Name"
      value = "create-order"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
  timeout = 10
}

resource "awscc_iam_role" "price_order_role" {
  assume_role_policy_document = jsonencode({
    "Statement" = [
      {
        "Action" = "sts:AssumeRole"
        "Effect" = "Allow"
        "Principal" = {
          "Service" = "lambda.amazonaws.com"
        }
      },
    ]
    "Version" = "2012-10-17"
  })
  managed_policy_arns = ["arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"]
  policies = [
    {
      policy_document = jsonencode({
        "Statement" = [
          {
            "Action"   = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:Scan", "dynamodb:BatchGetItem"]
            "Effect"   = "Allow"
            "Resource" = awscc_dynamodb_table.orders.arn
          },
        ]
        "Version" = "2012-10-17"
      })
      policy_name = "price-order-access"
    },
  ]
}

resource "awscc_lambda_function" "price_order" {
  code = {
    s3_bucket = aws_s3_object.price_order.bucket
    s3_key    = aws_s3_object.price_order.key
  }
  environment = {
    variables = {
      "ORDERS_TABLE" = awscc_dynamodb_table.orders.table_name
    }
  }
  handler     = "index.handler"
  memory_size = 128
  role        = awscc_iam_role.price_order_role.arn
  runtime     = "nodejs24.x"
  tags = [
    {
      key   = "Name"
      value = "price-order"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
  timeout = 10
}

resource "awscc_dynamodb_table" "orders" {
  attribute_definitions = [
    {
      attribute_name = "id"
      attribute_type = "S"
    },
  ]
  billing_mode = "PAY_PER_REQUEST"
  key_schema = jsonencode([
    {
      "AttributeName" = "id"
      "KeyType"       = "HASH"
    },
  ])
  tags = [
    {
      key   = "Name"
      value = "orders"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
}

resource "awscc_s3_bucket" "receipts" {
  tags = [
    {
      key   = "Name"
      value = "receipts"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
}

resource "awscc_sns_topic" "order_events" {
  tags = [
    {
      key   = "Name"
      value = "order-events"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
}

resource "awscc_sqs_queue" "emails" {
  redrive_policy = jsonencode({
    "deadLetterTargetArn" = awscc_sqs_queue.emails_dlq.arn
    "maxReceiveCount"     = 5
  })
  tags = [
    {
      key   = "Name"
      value = "emails"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
  visibility_timeout = 60
}

resource "awscc_iam_role" "send_email_role" {
  assume_role_policy_document = jsonencode({
    "Statement" = [
      {
        "Action" = "sts:AssumeRole"
        "Effect" = "Allow"
        "Principal" = {
          "Service" = "lambda.amazonaws.com"
        }
      },
    ]
    "Version" = "2012-10-17"
  })
  managed_policy_arns = ["arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"]
  policies = [
    {
      policy_document = jsonencode({
        "Statement" = [
          {
            "Action"   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
            "Effect"   = "Allow"
            "Resource" = awscc_sqs_queue.emails.arn
          },
          {
            "Action"   = ["s3:GetObject"]
            "Effect"   = "Allow"
            "Resource" = "${awscc_s3_bucket.receipts.arn}/*"
          },
        ]
        "Version" = "2012-10-17"
      })
      policy_name = "send-email-access"
    },
  ]
}

resource "awscc_lambda_function" "send_email" {
  code = {
    s3_bucket = aws_s3_object.send_email.bucket
    s3_key    = aws_s3_object.send_email.key
  }
  environment = {
    variables = {
      "RECEIPTS_BUCKET" = awscc_s3_bucket.receipts.bucket_name
    }
  }
  handler     = "index.handler"
  memory_size = 128
  role        = awscc_iam_role.send_email_role.arn
  runtime     = "nodejs24.x"
  tags = [
    {
      key   = "Name"
      value = "send-email"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
  timeout = 10
}

resource "awscc_events_event_bus" "orders_bus" {
  name = "orders-bus"
  tags = [
    {
      key   = "Name"
      value = "orders-bus"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
}

resource "awscc_iam_role" "audit_role" {
  assume_role_policy_document = jsonencode({
    "Statement" = [
      {
        "Action" = "sts:AssumeRole"
        "Effect" = "Allow"
        "Principal" = {
          "Service" = "lambda.amazonaws.com"
        }
      },
    ]
    "Version" = "2012-10-17"
  })
  managed_policy_arns = ["arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"]
}

resource "awscc_lambda_function" "audit" {
  code = {
    s3_bucket = aws_s3_object.audit.bucket
    s3_key    = aws_s3_object.audit.key
  }
  handler     = "index.handler"
  memory_size = 128
  role        = awscc_iam_role.audit_role.arn
  runtime     = "nodejs24.x"
  tags = [
    {
      key   = "Name"
      value = "audit"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
  timeout = 10
}

resource "awscc_lambda_permission" "create_order_from_orders_api" {
  action        = "lambda:InvokeFunction"
  function_name = awscc_lambda_function.create_order.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "arn:aws:execute-api:us-east-1:${split(":", awscc_lambda_function.create_order.arn)[4]}:${awscc_apigatewayv2_api.orders_api.api_id}/*"
}

resource "awscc_sns_subscription" "order_events_to_emails" {
  endpoint  = awscc_sqs_queue.emails.arn
  protocol  = "sqs"
  topic_arn = awscc_sns_topic.order_events.topic_arn
}

resource "awscc_sns_subscription" "order_events_to_audit" {
  endpoint  = awscc_lambda_function.audit.arn
  protocol  = "lambda"
  topic_arn = awscc_sns_topic.order_events.topic_arn
}

resource "awscc_lambda_permission" "audit_from_order_events" {
  action        = "lambda:InvokeFunction"
  function_name = awscc_lambda_function.audit.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = awscc_sns_topic.order_events.topic_arn
}

resource "awscc_sqs_queue" "emails_dlq" {
  message_retention_period = 1209600
  tags = [
    {
      key   = "Name"
      value = "emails-dlq"
    },
    {
      key   = "service"
      value = "orders"
    },
  ]
}

resource "awscc_lambda_event_source_mapping" "emails_to_send_email" {
  batch_size       = 10
  event_source_arn = awscc_sqs_queue.emails.arn
  function_name    = awscc_lambda_function.send_email.function_name
}

resource "awscc_events_rule" "orders_bus_to_audit" {
  event_bus_name = awscc_events_event_bus.orders_bus.name
  event_pattern = jsonencode({
    "source" = ["create-order"]
  })
  state = "ENABLED"
  targets = [
    {
      arn = awscc_lambda_function.audit.arn
      id  = "audit"
    },
  ]
}

resource "awscc_lambda_permission" "audit_from_orders_bus" {
  action        = "lambda:InvokeFunction"
  function_name = awscc_lambda_function.audit.function_name
  principal     = "events.amazonaws.com"
  source_arn    = awscc_events_rule.orders_bus_to_audit.arn
}

resource "awscc_sqs_queue_inline_policy" "emails_policy" {
  policy_document = jsonencode({
    "Statement" = [
      {
        "Action" = "sqs:SendMessage"
        "Condition" = {
          "ArnEquals" = {
            "aws:SourceArn" = awscc_sns_topic.order_events.topic_arn
          }
        }
        "Effect" = "Allow"
        "Principal" = {
          "Service" = "sns.amazonaws.com"
        }
        "Resource" = awscc_sqs_queue.emails.arn
      },
    ]
    "Version" = "2012-10-17"
  })
  queue = awscc_sqs_queue.emails.queue_url
}
