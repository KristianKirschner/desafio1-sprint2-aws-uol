#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { StoreStack } from "../lib/store-stack";

const app = new cdk.App();

new StoreStack(app, "KrissStoreStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: app.node.tryGetContext("region") ?? "us-east-1",
  },
  description: "Kriss Veículos - loja headless serverless (S3 + CloudFront + API + eventos)",
  // e-mail opcional que recebe os avisos de novas simulações: cdk deploy -c notificationEmail=voce@ex.com
  notificationEmail: app.node.tryGetContext("notificationEmail"),
});
