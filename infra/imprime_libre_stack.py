import os
from aws_cdk import (
    CfnOutput,
    Duration,
    RemovalPolicy,
    Stack,
    aws_apigatewayv2 as apigwv2,
    aws_apigatewayv2_integrations as integrations,
    aws_cloudfront as cloudfront,
    aws_cloudfront_origins as origins,
    aws_dynamodb as dynamodb,
    aws_ec2 as ec2,
    aws_iam as iam,
    aws_lambda as _lambda,
    aws_s3 as s3,
    aws_s3_assets as s3_assets,
)
from constructs import Construct


class ImprimeLibreStack(Stack):
    """Infraestructura completa de Imprime Libre (Free-Tier friendly para Hackatón México 2026)."""

    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        backend_dir = os.path.join(root_dir, "backend")
        wp_dir = os.path.join(root_dir, "wordpress")

        # 1. DynamoDB Single-Table (Capa gratuita permanente: 25 GB / On-Demand)
        table = dynamodb.Table(
            self,
            "ImprimeLibreTable",
            table_name="ImprimeLibreData",
            partition_key=dynamodb.Attribute(name="PK", type=dynamodb.AttributeType.STRING),
            sort_key=dynamodb.Attribute(name="SK", type=dynamodb.AttributeType.STRING),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            time_to_live_attribute="ttl",
            removal_policy=RemovalPolicy.DESTROY,
        )
        table.add_global_secondary_index(
            index_name="GSI1",
            partition_key=dynamodb.Attribute(name="GSI1PK", type=dynamodb.AttributeType.STRING),
            sort_key=dynamodb.Attribute(name="GSI1SK", type=dynamodb.AttributeType.STRING),
            projection_type=dynamodb.ProjectionType.ALL,
        )

        # 2. S3 privado para PDFs temporales (expiración automática en 24h)
        docs_bucket = s3.Bucket(
            self,
            "ImprimeLibreDocsBucket",
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            encryption=s3.BucketEncryption.S3_MANAGED,
            enforce_ssl=True,
            auto_delete_objects=True,
            removal_policy=RemovalPolicy.DESTROY,
            lifecycle_rules=[
                s3.LifecycleRule(
                    id="ExpireTempPdfs",
                    expiration=Duration.days(1),
                    enabled=True,
                )
            ],
            cors=[
                s3.CorsRule(
                    allowed_methods=[s3.HttpMethods.PUT, s3.HttpMethods.GET],
                    allowed_origins=["*"],
                    allowed_headers=["*"],
                    max_age=3000,
                )
            ],
        )

        internal_secret = os.environ.get("IMPRIME_LIBRE_INTERNAL_SECRET", "dev-internal-secret")
        station_token = os.environ.get("STATION_TOKEN", "dev-station-token")

        common_env = {
            "TABLE_NAME": table.table_name,
            "DOCS_BUCKET": docs_bucket.bucket_name,
            "PEY_API_BASE_URL": os.environ.get("PEY_API_BASE_URL", "https://api.pey.mx"),
            "PEY_API_KEY": os.environ.get("PEY_API_KEY", ""),
            "PEY_BANK_ACCOUNT_ID": os.environ.get("PEY_BANK_ACCOUNT_ID", ""),
            "PEY_WEBHOOK_SECRET": os.environ.get("PEY_WEBHOOK_SECRET", ""),
            "INTERNAL_SECRET": internal_secret,
            "STATION_TOKEN": station_token,
            "WP_SITE_URL": os.environ.get("WP_SITE_URL", ""),
        }

        def make_lambda(fn_id: str, handler_path: str, timeout_sec: int = 15) -> _lambda.Function:
            return _lambda.Function(
                self,
                fn_id,
                runtime=_lambda.Runtime.PYTHON_3_11,
                handler=handler_path,
                code=_lambda.Code.from_asset(
                    backend_dir,
                    exclude=["**/__pycache__", "**/*.pyc", ".venv", "tests"],
                ),
                environment=common_env,
                timeout=Duration.seconds(timeout_sec),
                memory_size=256,
            )

        health_fn = make_lambda("HealthFn", "lambdas.health.handler.handler", timeout_sec=10)
        payments_fn = make_lambda("PaymentsFn", "lambdas.payments.handler.handler", timeout_sec=20)
        webhooks_fn = make_lambda("WebhooksFn", "lambdas.webhooks.handler.handler", timeout_sec=20)
        stations_fn = make_lambda("StationsFn", "lambdas.stations.handler.handler", timeout_sec=15)

        table.grant_read_write_data(payments_fn)
        table.grant_read_write_data(webhooks_fn)
        table.grant_read_write_data(stations_fn)

        docs_bucket.grant_read_write(payments_fn)
        docs_bucket.grant_read_write(stations_fn)

        # 3. API Gateway HTTP API (v2) - bajo costo / Free Tier
        http_api = apigwv2.HttpApi(
            self,
            "ImprimeLibreHttpApi",
            api_name="imprime-libre-api",
            cors_preflight=apigwv2.CorsPreflightOptions(
                allow_headers=["Content-Type", "Authorization", "X-Internal-Secret", "X-Station-Token"],
                allow_methods=[
                    apigwv2.CorsHttpMethod.GET,
                    apigwv2.CorsHttpMethod.POST,
                    apigwv2.CorsHttpMethod.OPTIONS,
                ],
                allow_origins=["*"],
            ),
        )

        def add_route(path: str, methods: list[apigwv2.HttpMethod], fn: _lambda.Function, integ_id: str) -> None:
            http_api.add_routes(
                path=path,
                methods=methods,
                integration=integrations.HttpLambdaIntegration(integ_id, fn),
            )

        add_route("/health", [apigwv2.HttpMethod.GET], health_fn, "HealthInteg")
        add_route("/documents/upload-url", [apigwv2.HttpMethod.POST], payments_fn, "UploadUrlInteg")
        add_route("/payments/codi/qr", [apigwv2.HttpMethod.POST], payments_fn, "CodiQrInteg")
        add_route("/payments/codi/pn", [apigwv2.HttpMethod.POST], payments_fn, "CodiPnInteg")
        add_route("/payments/status/{order_id}", [apigwv2.HttpMethod.GET], payments_fn, "PayStatusInteg")
        add_route("/payments/verify/{order_id}", [apigwv2.HttpMethod.POST], payments_fn, "PayVerifyInteg")
        add_route("/payments/cancel/{order_id}", [apigwv2.HttpMethod.POST], payments_fn, "PayCancelInteg")
        add_route("/webhooks/pey", [apigwv2.HttpMethod.POST], webhooks_fn, "PeyWebhookInteg")
        add_route("/stations", [apigwv2.HttpMethod.GET], stations_fn, "ListStationsInteg")
        add_route("/stations/{station_id}/jobs", [apigwv2.HttpMethod.GET], stations_fn, "StationJobsInteg")
        add_route("/stations/{station_id}/heartbeat", [apigwv2.HttpMethod.POST], stations_fn, "HeartbeatInteg")
        add_route("/stations/{station_id}/next-job", [apigwv2.HttpMethod.GET], stations_fn, "NextJobInteg")
        add_route("/jobs/{job_id}/status", [apigwv2.HttpMethod.POST], stations_fn, "JobStatusInteg")
        add_route("/jobs/{job_id}/document", [apigwv2.HttpMethod.GET], stations_fn, "JobDocInteg")

        CfnOutput(self, "ApiUrl", value=http_api.api_endpoint)
        CfnOutput(self, "WebhookUrl", value=f"{http_api.api_endpoint}/webhooks/pey")
        CfnOutput(self, "TableName", value=table.table_name)
        CfnOutput(self, "DocsBucketName", value=docs_bucket.bucket_name)

        # 4. WordPress + WooCommerce en EC2 Free-Tier (t3.micro) + CloudFront HTTPS ($0 Free Tier)
        deploy_wp = str(self.node.try_get_context("deploy_wp") or "true").lower() == "true"
        if deploy_wp:
            wp_asset = s3_assets.Asset(self, "WordPressBundleAsset", path=wp_dir)
            vpc = ec2.Vpc.from_lookup(self, "DefaultVpc", is_default=True)
            wp_sg = ec2.SecurityGroup(
                self,
                "WordPressSG",
                vpc=vpc,
                description="HTTP/HTTPS para WordPress + WooCommerce Imprime Libre",
                allow_all_outbound=True,
            )
            wp_sg.add_ingress_rule(ec2.Peer.any_ipv4(), ec2.Port.tcp(80), "HTTP publico / CloudFront")

            wp_role = iam.Role(
                self,
                "WordPressEc2Role",
                assumed_by=iam.ServicePrincipal("ec2.amazonaws.com"),
                managed_policies=[
                    iam.ManagedPolicy.from_aws_managed_policy_name("AmazonSSMManagedInstanceCore")
                ],
            )
            wp_asset.grant_read(wp_role)

            user_data = ec2.UserData.for_linux()
            user_data.add_commands(
                "dnf update -y",
                "dnf install -y docker unzip awscli",
                "systemctl enable --now docker",
                "mkdir -p /usr/local/lib/docker/cli-plugins",
                "curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 -o /usr/local/lib/docker/cli-plugins/docker-compose",
                "chmod +x /usr/local/lib/docker/cli-plugins/docker-compose",
                "mkdir -p /opt/imprime-libre",
                f"aws s3 cp s3://{wp_asset.s3_bucket_name}/{wp_asset.s3_object_key} /tmp/wp-bundle.zip",
                "unzip -o /tmp/wp-bundle.zip -d /opt/imprime-libre",
                "rm -f /tmp/wp-bundle.zip",
                "cd /opt/imprime-libre/docker",
                f"echo 'IMPRIME_LIBRE_API_URL={http_api.api_endpoint}' > .env",
                f"echo 'IMPRIME_LIBRE_INTERNAL_SECRET={internal_secret}' >> .env",
                f"echo 'STATION_ID={os.environ.get('STATION_ID', 'estacion-01')}' >> .env",
                "docker compose up -d",
                "sleep 25",
                "docker compose exec -T wordpress bash -c 'bash /var/www/html/wp-content/plugins/imprime-libre/../../.. && true' || true",
                "docker cp /opt/imprime-libre/docker/setup-wp.sh $(docker compose ps -q wordpress):/tmp/setup-wp.sh",
                "docker compose exec -T wordpress bash /tmp/setup-wp.sh",
            )

            wp_instance = ec2.Instance(
                self,
                "WordPressInstance",
                vpc=vpc,
                vpc_subnets=ec2.SubnetSelection(subnet_type=ec2.SubnetType.PUBLIC),
                instance_type=ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MICRO),
                machine_image=ec2.MachineImage.latest_amazon_linux2023(),
                security_group=wp_sg,
                role=wp_role,
                user_data=user_data,
                block_devices=[
                    ec2.BlockDevice(
                        device_name="/dev/xvda",
                        volume=ec2.BlockDeviceVolume.ebs(20, volume_type=ec2.EbsDeviceVolumeType.GP3),
                    )
                ],
            )

            # CloudFront delante de EC2 para HTTPS gratuito sin dominio propio
            wp_cdn = cloudfront.Distribution(
                self,
                "WordPressCdn",
                comment="Imprime Libre WordPress HTTPS Free Tier",
                default_behavior=cloudfront.BehaviorOptions(
                    origin=origins.HttpOrigin(
                        wp_instance.instance_public_dns_name,
                        protocol_policy=cloudfront.OriginProtocolPolicy.HTTP_ONLY,
                    ),
                    viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
                    allowed_methods=cloudfront.AllowedMethods.ALLOW_ALL,
                    cache_policy=cloudfront.CachePolicy.CACHING_DISABLED,
                    origin_request_policy=cloudfront.OriginRequestPolicy.ALL_VIEWER,
                ),
            )

            CfnOutput(self, "WordPressPublicIp", value=wp_instance.instance_public_ip)
            CfnOutput(self, "WordPressHttpUrl", value=f"http://{wp_instance.instance_public_ip}")
            CfnOutput(self, "WordPressHttpsUrl", value=f"https://{wp_cdn.distribution_domain_name}")
