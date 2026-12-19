#!/bin/bash
set -eu

mongosh --host mongo:27017 --quiet <<'JS'
try {
  if (rs.status().ok) quit(0);
} catch (error) {
  rs.initiate({
    _id: 'rs0',
    members: [{ _id: 0, host: 'mongo:27017' }],
  });
}
JS

for _ in $(seq 1 30); do
  if mongosh --host mongo:27017 --quiet --eval 'const hello = db.hello(); quit((hello.isWritablePrimary || hello.ismaster) ? 0 : 1)'; then
    exit 0
  fi
  sleep 1
done

echo 'MongoDB replica set did not become primary' >&2
exit 1
