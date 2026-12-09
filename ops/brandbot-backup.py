#!/usr/bin/env python3
import hashlib
import json
import os
import re
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import boto3
from boto3.s3.transfer import TransferConfig
from botocore.config import Config


BACKUP_DIR = Path("/home/brandbot-infra/backup")
REPO = Path("/home/tg_const_main")
PREFIX = "brandbot/backups/"
KEEP_DAYS = 7
BACKUP_KEY = re.compile(
    r"brandbot/backups/\d{8}T\d{6}Z/(mongodb\.archive\.gz|media\.tar\.gz|manifest\.json)"
)


def storage():
    settings = json.loads((BACKUP_DIR / "s3.json").read_text())
    region = settings["region"]
    client = boto3.client(
        "s3",
        endpoint_url=f"https://{region}.digitaloceanspaces.com",
        region_name=region,
        aws_access_key_id=settings["key"],
        aws_secret_access_key=settings["secret"],
        config=Config(retries={"mode": "standard", "max_attempts": 5}),
    )
    return client, settings["bucket"]


def dump_database(path):
    uri = subprocess.check_output(
        ["docker", "exec", "tg_const_main-backend-1", "printenv", "MONGO_URI"],
        text=True,
    ).strip()
    address = subprocess.check_output(
        ["docker", "inspect", "--format",
         '{{(index .NetworkSettings.Networks "tg_const_main_default").IPAddress}}',
         "tg_const_mongodb"],
        text=True,
    ).strip()
    if not address or "@mongodb:27017/" not in uri:
        raise RuntimeError("Unexpected Brandbot MongoDB connection configuration")
    uri = uri.replace("@mongodb:27017/", f"@{address}:27017/", 1)
    # Keep the dump outside MongoDB's own 1 GiB memory limit.
    subprocess.run(
        ["/usr/bin/nice", "-n", "10", "/usr/bin/mongodump", "--config=/dev/stdin",
         "--db=tg_const_main", "--excludeCollection=admin_sessions",
         "--numParallelCollections=1", f"--archive={path}", "--gzip"],
        env={**os.environ, "GOMEMLIMIT": "384MiB"},
        input=f"uri: {json.dumps(uri)}\n".encode(),
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True,
    )
    subprocess.run(["gzip", "-t", str(path)], check=True)


def upload(client, bucket, prefix, path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    key = prefix + path.name
    metadata = {"sha256": digest.hexdigest()}
    client.upload_file(
        str(path), bucket, key, ExtraArgs={"Metadata": metadata},
        Config=TransferConfig(preferred_transfer_client="classic"),
    )
    headers = client.head_object(Bucket=bucket, Key=key)
    size = path.stat().st_size
    if headers["ContentLength"] != size or headers["Metadata"].get("sha256") != metadata["sha256"]:
        raise RuntimeError(f"S3 metadata verification failed for {key}")
    return {"key": key, "bytes": size, **metadata}


def prune(client, bucket, now):
    cutoff = now - timedelta(days=KEEP_DAYS)
    paginator = client.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=PREFIX):
        for item in page.get("Contents", []):
            key = item["Key"]
            if BACKUP_KEY.fullmatch(key) and item["LastModified"] < cutoff:
                client.delete_object(Bucket=bucket, Key=key)


def main():
    os.umask(0o077)
    client, bucket = storage()
    now = datetime.now(timezone.utc)
    prefix = PREFIX + now.strftime("%Y%m%dT%H%M%SZ") + "/"
    with tempfile.TemporaryDirectory(dir=BACKUP_DIR) as directory:
        work = Path(directory)
        database = work / "mongodb.archive.gz"
        media = work / "media.tar.gz"
        dump_database(database)
        subprocess.run(
            ["tar", "-czf", str(media), "-C", str(REPO / "backend"), "uploads", "promocodes"],
            check=True,
        )
        contents = [upload(client, bucket, prefix, path) for path in (database, media)]
        manifest = work / "manifest.json"
        manifest.write_text(json.dumps({"createdAt": now.isoformat(), "files": contents}, indent=2))
        upload(client, bucket, prefix, manifest)
    print(f"Verified S3 backup s3://{bucket}/{prefix}", flush=True)
    prune(client, bucket, now)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise SystemExit(f"Backup command {error.cmd[0]} failed with status {error.returncode}") from None
