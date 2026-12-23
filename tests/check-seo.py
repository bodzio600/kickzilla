"""Run against the public site after deployment with python3 tests/check-seo.py."""
import json
import re
import xml.etree.ElementTree as ET
from urllib.request import Request, urlopen

origin = "https://kickzilla.app"


def fetch(path, agent="kickzilla-site-check"):
    with urlopen(Request(origin + path, headers={"User-Agent": agent}), timeout=12) as res:
        assert res.status == 200 and res.url == origin + path
        return res.read().decode(), res.headers


robots, headers = fetch("/robots.txt")
assert headers.get_content_type() == "text/plain"
assert f"Sitemap: {origin}/sitemap.xml" in robots
guide, _ = fetch("/llms.txt")
xml, _ = fetch("/sitemap.xml")
urls = [e.text for e in ET.fromstring(xml).findall(".//{*}loc")]
assert sorted(urls) == [origin + path for path in ("/", "/pricing", "/status", "/terms")]
for url in urls:
    html, headers = fetch(url[len(origin):])
    assert url in guide and f'rel="canonical" href="{url}"' in html
    assert "<h1" in html and "noindex" not in headers.get("X-Robots-Tag", "")
    schema = re.search(r'<script type="application/ld\+json">(.*?)</script>', html)
    assert schema and json.loads(schema[1])["url"] == url
    print(url, "OK")

for path in ("/dashboard", "/login", "/reset-password"):
    assert fetch(path)[1]["X-Robots-Tag"] == "noindex"

for agent in ("Googlebot", "Bingbot", "OAI-SearchBot", "GPTBot", "ClaudeBot", "PerplexityBot"):
    assert "<h1" in fetch("/", agent)[0], agent
    print(agent, "OK")
