# The code of each function, zipped from its folder in functions/ and uploaded to a bucket of its own.
# A change to the code changes the key, and the function is deployed again.

resource "awscc_s3_bucket" "function_code" {
}

data "archive_file" "create_order" {
  type             = "zip"
  source_dir       = "${path.module}/../functions/create-order"
  output_path      = "${path.module}/.build/create-order.zip"
  output_file_mode = "0644"
}

resource "aws_s3_object" "create_order" {
  bucket = awscc_s3_bucket.function_code.bucket_name
  key    = "create-order/${data.archive_file.create_order.output_md5}.zip"
  source = data.archive_file.create_order.output_path
}

data "archive_file" "price_order" {
  type             = "zip"
  source_dir       = "${path.module}/../functions/price-order"
  output_path      = "${path.module}/.build/price-order.zip"
  output_file_mode = "0644"
}

resource "aws_s3_object" "price_order" {
  bucket = awscc_s3_bucket.function_code.bucket_name
  key    = "price-order/${data.archive_file.price_order.output_md5}.zip"
  source = data.archive_file.price_order.output_path
}

data "archive_file" "send_email" {
  type             = "zip"
  source_dir       = "${path.module}/../functions/send-email"
  output_path      = "${path.module}/.build/send-email.zip"
  output_file_mode = "0644"
}

resource "aws_s3_object" "send_email" {
  bucket = awscc_s3_bucket.function_code.bucket_name
  key    = "send-email/${data.archive_file.send_email.output_md5}.zip"
  source = data.archive_file.send_email.output_path
}

data "archive_file" "audit" {
  type             = "zip"
  source_dir       = "${path.module}/../functions/audit"
  output_path      = "${path.module}/.build/audit.zip"
  output_file_mode = "0644"
}

resource "aws_s3_object" "audit" {
  bucket = awscc_s3_bucket.function_code.bucket_name
  key    = "audit/${data.archive_file.audit.output_md5}.zip"
  source = data.archive_file.audit.output_path
}
