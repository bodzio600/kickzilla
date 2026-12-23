#!/usr/bin/env python3
"""Generate independent local configuration without reading another application."""
from pathlib import Path
import secrets
import os
root = Path(__file__).resolve().parents[1]
env_file = root / '.env'
template = (root / '.env.example').read_text()
if not env_file.exists():
 fd = os.open(env_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
 with os.fdopen(fd, 'w') as stream:
  stream.write(template)
 os.chmod(env_file, 0o600)

# Import missing settings on upgrades. Only remove an old file when every
# assignment is preserved verbatim in the root file.
def settings(text):
 return dict(line.split('=', 1) for line in text.splitlines()
             if line and not line.startswith('#') and '=' in line)

text = env_file.read_text()
values = settings(text)
legacy = []
for name in ['backend', 'frontend', 'worker']:
 path = root / name / '.env'
 if path.is_file():
  source = path.read_text()
  for key, value in settings(source).items():
   if key not in values:
    values[key] = value
    text += f'\n{key}={value}\n'
  if all(not line.strip() or line.startswith('#') or
         ('=' in line and values.get(line.split('=',1)[0]) == line.split('=',1)[1])
         for line in source.splitlines()):
   legacy.append(path)
  else:
   print(f'Conflicting settings preserved in {path}. Only root .env is used.')
for key in ['POSTGRES_PASSWORD','CHANNEL_CACHE_KEY']:
 if not values.get(key):
  new_value = secrets.token_hex(32)
  if key in values:
   text = '\n'.join(f'{key}={new_value}' if line == key+'=' else line for line in text.split('\n'))
  else:
   text += f'\n{key}={new_value}\n'
for key in ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "DISCORD_WEBHOOK_URL", "ADMIN_NOTIFICATION_EMAIL"]:
 if key not in values:
  text += f"\n{key}=\n"
if text != env_file.read_text():
 from tempfile import NamedTemporaryFile
 with NamedTemporaryFile(mode='w', dir=root, delete=False, prefix='.env.') as out:
  out.write(text)
 os.replace(out.name, env_file)
os.chmod(env_file, 0o600)
for path in legacy:
 path.unlink()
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
