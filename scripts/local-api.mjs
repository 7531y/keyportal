export const baseUrl = 'http://127.0.0.1:5400';

export class LocalApi {
  token = '';
  async request(method, path, body) {
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error('LOCAL_PATH_REQUIRED');
    const response = await fetch(baseUrl + path, {
      method,
      headers: { 'content-type': 'application/json', connection: 'close', origin: baseUrl, ...(path.startsWith('/api/keyportal/') ? { 'X-KeyPortal-Request': '1' } : {}), ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000), redirect: 'error',
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`${method} ${path}: HTTP ${response.status}, non-JSON response`); }
    return { status: response.status, body: data };
  }
  async ok(method, path, body) {
    const result = await this.request(method, path, body);
    if (result.status >= 400 || result.body.success === false) {
      // Never include input bodies or credentials in error output.
      throw new Error(`${method} ${path}: HTTP ${result.status}: ${result.body.message ?? result.body.error?.message ?? 'request failed'}`);
    }
    return result.body;
  }
  async login(credentials) {
    const result = await this.ok('POST', '/api/user/login', credentials);
    this.token = result.data?.access_token;
    if (!this.token) throw new Error('LOGIN_DID_NOT_RETURN_SESSION');
    return result.data;
  }
}
