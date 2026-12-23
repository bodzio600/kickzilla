#!/usr/bin/env python3
"""Generate independent local configuration without reading another application."""
from pathlib import Path
import secrets
import os
root = Path(__file__).resolve().parents[1]
files = {
 '.env': '# Local configuration. Never commit this file.\nCOMPOSE_PROJECT_NAME=kickzilla\nFRONTEND_PORT=3100\nAPI_PORT=8100\nFRONTEND_BIND=127.0.0.1\nPOSTGRES_DB=kickzilla\nPOSTGRES_USER=kickzilla\nPOSTGRES_PASSWORD=' + secrets.token_hex(32) + '\nAPP_URL=http://localhost:3100\nCOOKIE_SECURE=false\nSTRIPE_SECRET_KEY=\nSTRIPE_WEBHOOK_SECRET=\n',
 'backend/.env': '# Backend runtime. Database credentials are injected by Compose.\nNODE_ENV=production\n',
 'worker/.env': '# Live worker. No connections start until requested from the dashboard.\nRUST_LOG=info\nKICK_HTTP_BASE=https://kick.com\nKICK_WS_BASE=wss://websockets.kick.com\nKICK_CLIENT_TOKEN=\nMAX_TOTAL_VIEWERS=600\nPROXY_DIR=/app/proxies\n',
 'frontend/.env': '# Frontend uses the same-origin /api proxy. No secrets belong here.\nVITE_APP_NAME=kickZILLA\n'
}
for name, content in files.items():
 path = root / name
 if not path.exists():
  fd=os.open(path, os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
  with os.fdopen(fd,'w') as stream: stream.write(content)
  print('Created ' + name)
# Only the API and worker share this key. Keep it stable across redeployments.
env_file = root / '.env'
if not any(line.startswith('CHANNEL_CACHE_KEY=') and line.split('=', 1)[1].strip()
           for line in env_file.read_text().splitlines()):
 with env_file.open('a') as stream:
  stream.write('\nCHANNEL_CACHE_KEY=' + secrets.token_hex(32) + '\n')
proxy_dir = root / 'worker/proxies'
proxy_dir.mkdir(mode=0o750, exist_ok=True)
os.chmod(proxy_dir, 0o750)
for name in ['default', 'tokens']:
 path = proxy_dir / (name + '.txt')
 if not path.exists():
  fd = os.open(path, os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o640)
  with os.fdopen(fd, 'w') as stream:
   stream.write((proxy_dir / (name + '.example.txt')).read_text())
 os.chmod(path, 0o640)
