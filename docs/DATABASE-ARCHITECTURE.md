# SkillBridge Database & Data Architecture

This document is the agreed database plan for SkillBridge 2.0. It deliberately separates services that are implemented in the current codebase from services that still need infrastructure credentials and deployment configuration.

## 1. Data ownership

| Data / feature | System of record | Notes |
| --- | --- | --- |
| Users, credentials metadata, profiles, roles | MongoDB Atlas | Password hashes only; never plaintext passwords |
| Companies, job postings, external-job metadata | MongoDB Atlas | Store provider IDs, canonical apply URL, first/last-seen and expiry timestamps for aggregated jobs |
| Applications, saved jobs, resumes' extracted analysis, interview sessions | MongoDB Atlas | Keep relational references and indexes here |
| AI conversations, user preferences, notifications, reports | MongoDB Atlas | Main transactional application records |
| Admin identity record, owner flag, audit events | MongoDB Atlas | Exactly one bootstrapped `isSuperAdmin=true` account; never trust client-provided roles |
| Uploaded resume files, generated documents, avatars, logos | Cloudflare R2 or AWS S3 | Private bucket; store object key and metadata in MongoDB, use short-lived signed URLs |
| Cache, throttling counters, ephemeral session/revocation data | Redis | Never the only copy of important user or admin data |
| Background processing | Redis + BullMQ | Resume parsing, AI jobs, email, job-feed refresh, notifications |
| Keyword/faceted job search | MongoDB Atlas Search | Start with Atlas indexes; only add Elasticsearch/OpenSearch if query scale or features require it |
| Semantic retrieval for SkillBridge/SASI knowledge | MongoDB Atlas Vector Search | Keep source records in MongoDB; vectors are derived indexes, not the canonical record |
| High-volume analytics (future) | ClickHouse or BigQuery | Choose one only after operational analytics outgrow MongoDB aggregation |

## 2. Services intentionally not selected

Do not install Oracle, MySQL, SQL Server, PostgreSQL, MariaDB, Db2, Aurora, Spanner, DocumentDB, Cosmos DB, DynamoDB, Snowflake, Databricks, Cassandra, ScyllaDB, Neo4j, Elasticsearch, Pinecone, Milvus and Weaviate just to increase database count. These are alternatives or specialized systems, not extra security layers.

PostgreSQL could be a valid future replacement for some transactional data, but a second source of truth is not justified while the current application uses Mongoose. Pinecone/Milvus/Weaviate are not needed while Atlas Vector Search can meet the retrieval requirement.

## 3. Security boundaries

- MongoDB is private to the backend network. Use TLS, least-privilege DB users, IP/network restrictions, backups, and a separate production database.
- The Angular app must never receive database credentials, Redis credentials, storage secret keys, Resend keys, or AI provider keys.
- Admin authorization is enforced in Express on every admin route. Hiding a button in Angular is not authorization.
- Admin passwords are hashed; email-change OTPs are stored as keyed hashes with an expiry and attempt limit.
- Credential changes rotate the per-user JWT token version so previously issued access tokens are rejected.
- Production MongoDB connection failure is a fatal startup error; the process must never silently use an in-memory database.
- Audit records should be exported/replicated to protected log storage when production compliance and operational needs justify it.

## 4. Phased implementation status

### Phase 1 — Current branch
- MongoDB/Mongoose remains the primary source of truth.
- Single-owner Super Admin bootstrap, authorization, profile/password security, and production DB fail-fast behavior are implemented in the current feature branch.
- Email OTP delivery has a Resend adapter but still requires `RESEND_API_KEY` and a verified `EMAIL_FROM` sender.
- Login MFA and a managed Identity Provider are not implemented in this phase; the email OTP here is only for confirming an admin email change.
- Redis, BullMQ, R2/S3, Atlas Search, Vector Search, and warehouse integrations are not provisioned by this branch.

### Phase 2 — Infrastructure-backed services
1. Provision a private MongoDB Atlas cluster and migrate/verify existing records before changing the production `MONGODB_URI`.
2. Provision Redis and add BullMQ queues with idempotent jobs, retry/backoff, dead-letter handling, and queue monitoring.
3. Provision a private R2/S3 bucket, configure upload size/type checks, malware scanning, encryption, lifecycle policies, and signed download URLs. Migrate current local uploads without breaking stored links.
4. Configure Atlas Search and Vector Search indexes only after the relevant search/RAG use cases and embedding model dimensions are finalized.

### Phase 3 — Scale-driven analytics
- Add either ClickHouse or BigQuery if analytics volume warrants it.
- Replicate analytics events asynchronously; do not let analytics outages block login, applications, or other transactional actions.

## 5. Production rollout checklist

- Set `NODE_ENV=production`, strong `JWT_SECRET`, persistent `MONGODB_URI`, and `USE_MEMORY_DB=false`.
- Provision the single Super Admin once with `npm run admin:bootstrap`; keep the bootstrap password in a secret manager and rotate it through Admin Settings afterward.
- Set `RESEND_API_KEY` and a verified `EMAIL_FROM` value to enable email changes.
- Configure MongoDB TLS, network allow-list, least-privilege access, encrypted backups and a tested restore procedure.
- Add Redis/object storage only after provisioning the services and supplying their server-side secrets.
- Run backend tests, Angular production build, authentication regression checks, admin authorization tests, and a backup-restore rehearsal before deploying.
