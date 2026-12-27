// Liten oversetter mellom Netlifys Request/Response og handlerne i api/, som er skrevet som (req, res).
export function makeRes() {
  const res = {
    statusCode: 200, headers: new Headers(), body: null,
    status(code) { res.statusCode = code; return res; },
    setHeader(k, v) { res.headers.set(k, String(v)); return res; },
    json(data) { if (!res.headers.has('content-type')) res.headers.set('content-type', 'application/json; charset=utf-8'); res.body = JSON.stringify(data); return res; },
    end(data) { if (data != null) res.body = data; return res; }
  };
  return res;
}
