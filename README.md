# aws-bedrock-knowledgebase-rag

![CI](https://github.com/satoshif1977/aws-bedrock-knowledgebase-rag/actions/workflows/ci.yml/badge.svg)
![Go Test](https://github.com/satoshif1977/aws-bedrock-knowledgebase-rag/actions/workflows/go-test.yml/badge.svg)
![TypeScript Test](https://github.com/satoshif1977/aws-bedrock-knowledgebase-rag/actions/workflows/ts-test.yml/badge.svg)
[![codecov](https://codecov.io/gh/satoshif1977/aws-bedrock-knowledgebase-rag/graph/badge.svg)](https://codecov.io/gh/satoshif1977/aws-bedrock-knowledgebase-rag)
![AWS](https://img.shields.io/badge/AWS-232F3E?style=flat&logo=amazon-aws&logoColor=white)
![Python](https://img.shields.io/badge/Python-3776AB?style=flat&logo=python&logoColor=white)
![Go](https://img.shields.io/badge/Go-00ADD8?style=flat&logo=go&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![Terraform](https://img.shields.io/badge/Terraform-623CE4?style=flat&logo=terraform&logoColor=white)
![Claude Code](https://img.shields.io/badge/Built%20with-Claude%20Code-orange?logo=anthropic)
![Claude Cowork](https://img.shields.io/badge/Daily%20Use-Claude%20Cowork-blueviolet?logo=anthropic)
![Claude Skills](https://img.shields.io/badge/Custom-Skills%20Configured-green?logo=anthropic)


## デモ

![デモ GIF](docs/demo/demo.gif)


Amazon Bedrock Knowledge Bases × OpenSearch Serverless を使ったネイティブ RAG（検索拡張生成）の実装 PoC。

## 動作画面

| Streamlit Web UI（セマンティック検索 Q&A） | Bedrock Knowledge Bases（データソース同期済み） |
|---|---|
| ![Streamlit UI](docs/screenshots/05_streamlit_ui_answer.png) | ![KB Datasource](docs/screenshots/01_bedrock_kb_datasource_indexed.png) |

| OpenSearch Serverless（Vectorsearch コレクション） | Lambda 関数 |
|---|---|
| ![OpenSearch](docs/screenshots/06_opensearch_collection_detail.png) | ![Lambda](docs/screenshots/07_lambda_function_list.png) |

---

## アーキテクチャ

![アーキテクチャ図](docs/Bedrock%20Knowledge%20Bases%20%C3%97%20OpenSearch%20Serverless%20RAG.png)

```
ユーザー（Streamlit / API）
    │
    ▼
Amazon Bedrock Knowledge Bases
    │  retrieve_and_generate()
    ├─▶ OpenSearch Serverless（VECTORSEARCH）
    │       │ ベクトル検索
    │       └─▶ Amazon Titan Embed Text v2（エンベディング）
    │
    └─▶ Amazon S3（ドキュメントストア）
    │
    ▼
Claude 3.5 Haiku（回答生成）
```

**補足:** API Gateway + Lambda 経由でも同じ RAG クエリを実行可能。

## 構成要素

| サービス | 役割 |
|---|---|
| Amazon Bedrock Knowledge Bases | RAG パイプライン統括（検索＋生成） |
| OpenSearch Serverless (VECTORSEARCH) | ベクトルインデックスのホスティング |
| Amazon Titan Embed Text v2 | テキスト → 1024次元ベクトル変換 |
| Claude 3.5 Haiku | セマンティック検索結果をもとに日本語回答生成 |
| Amazon S3 | Knowledge Base のドキュメントソース |
| AWS Lambda + API Gateway | RAG クエリ用 REST API |
| Streamlit | Web UI |

## 前回の aws-rag-knowledgebase との違い

| 項目 | aws-rag-knowledgebase（旧） | **本リポジトリ（新）** |
|---|---|---|
| ベクトルDB | なし（全文検索のみ） | OpenSearch Serverless |
| RAG実装 | Lambda で手動実装 | Bedrock Knowledge Bases ネイティブ |
| エンベディング | なし | Titan Embed Text v2 |
| 検索精度 | キーワードマッチ | セマンティック検索 |
| コード量 | 多い | 少ない（マネージドサービス活用） |

## 言語並置実装（Python / Go / TypeScript）

同一の RAG クエリロジックを 3 言語で実装しています。

| 言語 | ファイル | 役割 | テスト |
|---|---|---|---|
| Python | `lambda/query_handler.py` | Lambda 本体（デプロイ済み） | `lambda/test_query_handler.py` |
| Go | `lambda_go/query_handler/main.go` | Go 並置版 Lambda | `main_test.go`（20件） |
| TypeScript | `client_ts/prepare-query.ts` | クエリ受付の統合層（サニタイズ→検証→構造化ログ） | `prepare-query.test.ts`（48件） |
| TypeScript | `client_ts/rag-client.ts` | 検証・正規化・レスポンス加工 | `rag-client.test.ts`（77件）・`rag-client.detail.test.ts`（21件） |
| TypeScript | `client_ts/sanitize.ts` | 入力の無害化・プロンプトインジェクション検出 | `sanitize.test.ts`（31件） |
| TypeScript | `client_ts/logger.ts` | 構造化ログ（機密情報マスキング付き） | `logger.test.ts`（138件） |

### Python / Go / TypeScript 比較

| 比較点 | Python | Go | TypeScript |
|---|---|---|---|
| コールドスタート | 普通 | 高速（バイナリ実行） | 普通 |
| 型安全性 | 型ヒントで対応 | 構造体で厳密 | 型定義ファイルで厳密 |
| テスト | pytest | go test | Jest + ts-jest |
| バリデーション | 関数で実装 | 関数で実装 | ValidationResult 型で統一 |
| クエリ受付の入口 | `lambda_handler()` | `Handler()` | `prepareQuery()` |

### TypeScript 側のクエリ受付の流れ

Python 版 `query_handler.py` が 1 関数で行っている処理を、`prepareQuery()` が同じ順序でたどります。

```
prepareQuery(req)
  ① sanitize.ts   sanitizeAndCheck()  … 制御文字の除去・インジェクション検出
  ② rag-client.ts validateRequest()   … query / numResults / mode / filter の検証
  ③ rag-client.ts normalizeRequest()  … 既定値の補完（numResults=5・mode=rag）
  ④ logger.ts     info / warn         … 構造化ログ（★クエリ本文は出さない）
  → outcome: "ok" | "unsafe" | "invalid"
```

`outcome` は `outcomeToStatusCode()` で HTTP ステータス（200 / 403 / 400）へ写せます。

**クエリ本文はログに出しません。** 記録するのは文字数と検出理由だけです。
ユーザー入力をそのまま CloudWatch Logs へ流すと、後から消せないためです。

## ディレクトリ構成

```
aws-bedrock-knowledgebase-rag/
├── app.py                    # Streamlit Web UI
├── requirements.txt          # Python 依存パッケージ
├── docs/
│   └── sample-hr-faq.txt    # テスト用 FAQ ドキュメント
├── lambda/
│   ├── query_handler.py     # Lambda 関数（RAG クエリ・Python）
│   └── test_query_handler.py
├── lambda_go/
│   └── query_handler/
│       ├── main.go          # Go 並置版 Lambda
│       ├── main_test.go     # Go ユニットテスト（20件）
│       └── go.mod
├── client_ts/                    # Jest テスト計 315 件
│   ├── types.ts             # TypeScript 型定義
│   ├── prepare-query.ts     # クエリ受付の統合層（下の 3 つを束ねる）
│   ├── rag-client.ts        # 検証・正規化・レスポンス加工
│   ├── sanitize.ts          # 入力の無害化・インジェクション検出
│   ├── logger.ts            # 構造化ログ（機密情報マスキング付き）
│   ├── prepare-query.test.ts
│   ├── rag-client.test.ts
│   ├── rag-client.detail.test.ts
│   ├── sanitize.test.ts
│   ├── logger.test.ts
│   ├── package.json
│   └── tsconfig.json
├── environments/
│   └── dev/
│       ├── main.tf          # ルート設定（モジュール呼び出し）
│       ├── variables.tf
│       ├── outputs.tf
│       └── terraform.tfvars.example
└── modules/
    ├── opensearch/          # OpenSearch Serverless コレクション
    ├── knowledge_base/      # Bedrock Knowledge Base + S3
    └── lambda/              # Lambda + API Gateway
```

## セットアップ手順

### 1. 前提条件

- Terraform >= 1.6
- AWS CLI 設定済み（`aws-vault` 推奨）
- Bedrock モデルアクセス有効化済み（東京リージョン）
  - `amazon.titan-embed-text-v2:0`
  - `anthropic.claude-3-5-haiku-20241022-v1:0`

### 2. Terraform デプロイ

```bash
cd environments/dev
cp terraform.tfvars.example terraform.tfvars
# terraform.tfvars を編集（プロジェクト名・リージョン等）

terraform init
terraform apply
```

### 3. OpenSearch ベクトルインデックス作成

Terraform apply 後、**Knowledge Base 作成前に**ベクトルインデックスを手動作成する必要があります。

```bash
pip install opensearch-py requests-aws4auth

python -c "
from opensearchpy import OpenSearch, RequestsHttpConnection
from requests_aws4auth import AWS4Auth
import boto3

ENDPOINT = '<コレクションエンドポイント>'  # terraform output で確認
INDEX_NAME = 'bedrock-knowledge-base-default-index'

session = boto3.Session()
creds = session.get_credentials()
awsauth = AWS4Auth(creds.access_key, creds.secret_key, 'ap-northeast-1', 'aoss', session_token=creds.token)

client = OpenSearch(hosts=[ENDPOINT], http_auth=awsauth, use_ssl=True, verify_certs=True, connection_class=RequestsHttpConnection)

client.indices.create(index=INDEX_NAME, body={
    'settings': {'index': {'knn': True}},
    'mappings': {'properties': {
        'bedrock-knowledge-base-default-vector': {
            'type': 'knn_vector', 'dimension': 1024,
            'method': {'name': 'hnsw', 'engine': 'faiss', 'space_type': 'l2'}
        },
        'AMAZON_BEDROCK_TEXT_CHUNK': {'type': 'text'},
        'AMAZON_BEDROCK_METADATA': {'type': 'text', 'index': False}
    }}
})
print('Index created!')
"

# インデックス作成後、再度 apply
terraform apply
```

### 4. ドキュメントをアップロードして同期

```bash
# S3 にドキュメントをアップロード
aws s3 cp docs/sample-hr-faq.txt s3://<バケット名>/

# Knowledge Base の同期を実行
aws bedrock-agent start-ingestion-job \
  --knowledge-base-id <KB_ID> \
  --data-source-id <DS_ID> \
  --region ap-northeast-1
```

### 5. Streamlit Web UI を起動

```bash
# aws-vault を使う場合
aws-vault exec <プロファイル名> -- streamlit run app.py
```

ブラウザで `http://localhost:8501` を開き、サイドバーに Knowledge Base ID を入力して質問してください。

## コスト目安（東京リージョン）

| リソース | 課金体系 | 目安 |
|---|---|---|
| OpenSearch Serverless | OCU 時間課金（最低 2 OCU） | **約 $0.24/時間** |
| Bedrock（Titan Embed） | トークン課金 | 微小 |
| Bedrock（Claude 3.5 Haiku） | トークン課金 | 微小 |
| Lambda + API Gateway | リクエスト課金 | 微小 |

> **注意:** OpenSearch Serverless は起動しているだけで課金されます。演習後は必ず `terraform destroy` を実行してください。

## 演習後のクリーンアップ

```bash
cd environments/dev
terraform destroy
```

> S3 バケットにバージョニングが有効の場合、バージョン・DeleteMarker を削除してから destroy を実行してください。

## 学習ポイント

- **Bedrock Knowledge Bases のネイティブ RAG**: `retrieve_and_generate()` 1 API コールで検索〜生成まで完結
- **OpenSearch Serverless VECTORSEARCH**: サーバー管理不要のベクトル DB。Bedrock との統合が容易
- **Titan Embed Text v2**: 1024 次元ベクトル。日本語対応
- **チャンキング戦略**: FIXED_SIZE（300 トークン、20% オーバーラップ）で文書分割
- **前回との比較**: マネージドサービス活用でコード量が大幅削減、検索精度が向上

## 学習で気づいたこと・躓いたポイント

### Bedrock Knowledge Bases

- **OpenSearch Serverless ベクトルインデックスは Terraform 外で手動作成が必要**: Knowledge Base 作成前に `knn_vector` タイプのインデックスを OpenSearch に作成しておく必要がある。Terraform だけでは完結しないため、手順書（README）への記載が重要。
- **`retrieve_and_generate()` は推論プロファイルをサポートしない**: 通常チャットで使うクロスリージョン推論プロファイル ARN（`jp.*`）はこの API では使えない。`anthropic.claude-3-5-haiku-20241022-v1:0` など基盤モデル ARN を直接指定する必要がある。
- **OpenSearch Serverless は起動しているだけで課金される**: 最低 2 OCU（約 $0.24/時間）の課金が発生する。演習後は必ず `terraform destroy` を実行しないとコストが積み上がる。MEMORY として必ず残す。

### Terraform

- **OpenSearch Serverless と Bedrock Knowledge Base の依存関係**: OpenSearch コレクションが作成され、インデックスが存在することを確認してから Knowledge Base を作成する順序が必要。`depends_on` だけでなく、インデックス作成は Python スクリプトで明示的に実行する手順が確実。
- **S3 バージョニング有効バケットの `terraform destroy` 失敗**: バージョニング有効時は削除マーカーが残るため destroy が失敗する。先に `aws s3api delete-object` でバージョンを手動削除する。

### セマンティック検索の精度

- **チャンキング戦略が検索精度に直結**: FIXED_SIZE（300 トークン / 20% オーバーラップ）だと短い FAQ 文書では 1 チャンクに収まり、オーバーラップが無駄になる。文書の長さに合わせて `DEFAULT`（意味単位）か `FIXED_SIZE` を選ぶのが重要。
- **日本語ドキュメントは Titan Embed Text v2 が有効**: 英語モデルより日本語のセマンティック検索精度が高く、1024 次元ベクトルで細かいニュアンスも捉えられる。

---

## トラブルシューティング

| 症状 | 原因 | 対処法 |
|---|---|---|
| Knowledge Base 作成で `ConflictException` | ベクトルインデックスが未作成 | セットアップ手順 3 のインデックス作成スクリプトを先に実行 |
| `retrieve_and_generate()` で `ValidationException` | 推論プロファイル ARN を使用している | 基盤モデル ARN（`anthropic.claude-3-5-haiku-20241022-v1:0`）を直接指定する |
| Streamlit で回答が空になる | ドキュメントの同期が未実行 | `aws bedrock-agent start-ingestion-job` で同期を実行してから再試行 |
| `terraform destroy` が失敗 | S3 バージョニング有効バケットの削除マーカー | `aws s3api list-object-versions` → 手動削除 → `destroy` |
| OpenSearch の接続エラー | コレクションエンドポイントが未取得 | `terraform output opensearch_endpoint` で確認してスクリプトに設定 |

---

## ローカル開発・テスト方法

### Streamlit Web UI のローカル起動

```bash
pip install -r requirements.txt
aws-vault exec personal-dev-source -- streamlit run app.py
# http://localhost:8501 → サイドバーに Knowledge Base ID を入力
```

### Lambda RAG クエリの直接テスト

```bash
aws-vault exec personal-dev-source -- aws lambda invoke \
  --function-name <lambda-function-name> \
  --payload '{"query": "有給休暇の申請方法は？"}' \
  response.json
cat response.json
```

### Knowledge Base 同期状況の確認

```bash
aws-vault exec personal-dev-source -- aws bedrock-agent list-ingestion-jobs \
  --knowledge-base-id <KB_ID> \
  --data-source-id <DS_ID>
```

---

## AI 活用について

本プロジェクトは以下の Anthropic ツールを活用して開発しています。

| ツール | 用途 |
|---|---|
| **Claude Code** | インフラ設計・コード生成・デバッグ・コードレビュー。コミットまで一貫してサポート |
| **Claude Cowork** | 技術調査・設計相談・ドキュメント作成を日常的に活用。AI との協働を業務フローに組み込んでいる |
| **カスタム Skills** | Terraform / Python / AWS に特化した Skills を設定・継続的に更新。自分の技術スタックに最適化したワークフローを構築 |

> AI を「使う」だけでなく、自分の業務・技術スタックに合わせて**設定・運用・改善し続ける**ことを意識しています。

---

## 関連リポジトリ

- [aws-rag-knowledgebase](https://github.com/satoshif1977/aws-rag-knowledgebase) - 前バージョン（S3 + Lambda + Bedrock 手動 RAG）
- [aws-bedrock-agent](https://github.com/satoshif1977/aws-bedrock-agent) - Bedrock Agent を使った FAQ ボット
- [aws-ecs-bedrock-chat](https://github.com/satoshif1977/aws-ecs-bedrock-chat) - ECS Fargate + Bedrock チャットアプリ（RAG モード搭載）

## Security

See [SECURITY.md](SECURITY.md) for vulnerability reporting and security policies.
