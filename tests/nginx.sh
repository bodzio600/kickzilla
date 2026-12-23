#!/usr/bin/env bash
# Test the production rules in a private network namespace with a stub API.
set -euo pipefail
cd "$(dirname "$0")/.."
conf=$(mktemp)
trap 'rm -f "$conf"; if [[ -n ${container:-} ]]; then docker rm -f "$container" >/dev/null; fi' EXIT
sed 's/set_real_ip_from 192.168.1.1;/set_real_ip_from 127.0.0.1;/;s|http://backend:8100|http://127.0.0.1:8100|' frontend/nginx.conf > "$conf"
echo 'server { listen 8100; return 200 "$http_x_real_ip"; }' >> "$conf"
container=$(docker run -d --network none -v "$conf:/etc/nginx/conf.d/default.conf:ro" kickzilla-frontend:local)
pid=$(docker inspect -f '{{.State.Pid}}' "$container")
nsenter -t "$pid" -n python3 - <<'PY'
import http.client, time
for _ in range(50):
    try:
        c = http.client.HTTPConnection('127.0.0.1', timeout=3)
        c.connect()
        break
    except ConnectionRefusedError:
        time.sleep(.1)

def request(ip, path='/api/auth/verify', cookie=''):
    c.putrequest('POST' if path.endswith('verify') else 'GET', path)
    c.putheader('X-Forwarded-For', '192.0.2.99, ' + ip)
    c.putheader('X-Forwarded-For', '162.158.102.61')
    c.putheader('Cookie', 'kz_session=' + cookie)
    c.endheaders()
    r = c.getresponse()
    return r.status, r.getheader('Retry-After'), r.read().decode()

for i in range(30):
    assert request('192.0.2.1', cookie=str(i)) == (200, None, '192.0.2.1')
assert request('192.0.2.1')[:2] == (429, '30')
assert request('2001:db8::1') == (200, None, '2001:db8::1')
for i in range(110):
    result = request('192.0.2.2', '/api/auth/me', 'a'*64)
assert result[:2] == (429, '1'), result
assert request('192.0.2.2', '/api/auth/me', 'b'*64)[0] == 200
for i in range(100):
    result = request('192.0.2.2', '/api/auth/me', f'{i:064x}')
assert result[0] == 429
for i in range(60):
    result = request('192.0.2.3', '/pricing')
assert result[:2] == (429, '1'), result
assert request('192.0.2.4', '/pricing')[0] == 200
print('PASS: proxy chain, IPv6, per-IP and session limits, Retry-After')
PY
