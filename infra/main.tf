terraform {
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.38"
    }
    helm = {
      source  = "hashicorp/helm"
      version = "~> 2.17"
    }
  }
}

provider "kubernetes" {
  config_path    = "~/.kube/config"
  config_context = "colima"
}

provider "helm" {
  kubernetes {
    config_path    = "~/.kube/config"
    config_context = "colima"
  }
}

resource "kubernetes_namespace_v1" "app" {
  metadata {
    name = "url-shortener"
  }
}

# Read every YAML document in ../k8s and manage each one as a resource
locals {
  manifests = flatten([
    for f in fileset("${path.module}/../k8s", "*.yaml") : [
      for doc in split("\n---\n", file("${path.module}/../k8s/${f}")) : yamldecode(doc)
    ]
  ])
}

resource "kubernetes_manifest" "app" {
  for_each = { for m in local.manifests : "${m.kind}/${m.metadata.name}" => m }

  manifest = merge(each.value, {
    metadata = merge(each.value.metadata, {
      namespace = kubernetes_namespace_v1.app.metadata[0].name
    })
  })
}