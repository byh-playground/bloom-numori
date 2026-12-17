"""Export the playable source page as a self-contained HTML Share file."""
import base64
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STYLESHEET = re.compile(r'<link rel="stylesheet" href="([^"]+)"\s*/?>')
SCRIPT = re.compile(r'<script (?:type="module" )?src="([^"]+)"></script>')
IMAGE = re.compile(r"""(["'])(assets/[^"']+\.webp)\1""")
PWA_HEAD = re.compile(r"(?m)^ +<!-- bloom-pwa:start -->.*?<!-- bloom-pwa:end -->\n", re.DOTALL)
PWA_SCRIPT = re.compile(r'^ +<script type="module" src="pwa\.js"></script>\n', re.MULTILINE)


def source(name):
    return (ROOT / name).read_text(encoding="utf-8-sig")


def simulation_bootstrap():
    runtime = source("simulation-runtime.mjs")
    runtime = re.sub(r"(?m)^import '[^']+';\n", "", runtime)
    sdk_import = "./vendor/simulation-host.js"
    if runtime.count(sdk_import) != 1:
        raise ValueError("Expected one GameKit simulation host import in the packed runtime.")
    def text(value):
        return json.dumps(value).replace("<", "\\u003c")
    runtime = source("match-session.js") + "\n" + runtime
    return f"""<script>
    (() => {{
        const asModule = code => URL.createObjectURL(new Blob([code], {{type: 'text/javascript'}}));
        const hostUrl = asModule({text(source("vendor/simulation-host.js"))});
        const runtimeUrl = asModule({text(runtime)}.replace({text(sdk_import)}, () => hostUrl));
        globalThis.NumoriPackedSimulation = {{
            assets: import(hostUrl).then(host => ({{
                ...host, mode: 'inline', workerUrl: null, runtimeModuleUrl: runtimeUrl
            }}))
        }};
    }})();
    </script>
    """


def pack():
    def embed_image(match):
        quote, filename = match.groups()
        payload = base64.b64encode((ROOT / filename).read_bytes()).decode("ascii")
        return quote + "data:image/webp;base64," + payload + quote

    body = source("index.html")
    body = PWA_HEAD.sub("", body)
    body = PWA_SCRIPT.sub("", body)
    body = STYLESHEET.sub(lambda match: "<style>\n" + source(match[1]) + "</style>", body)
    body = IMAGE.sub(embed_image, body)
    body = SCRIPT.sub(lambda match: "<script>\n" + source(match[1]) + "</script>", body)
    body = body.replace("</head>", simulation_bootstrap() + "</head>", 1)
    tmp = ROOT / "numori-beta.part"
    tmp.write_text(body, encoding="utf-8", newline="\n")
    os.replace(tmp, ROOT / "numori-beta.html")


if __name__ == "__main__":
    pack()
