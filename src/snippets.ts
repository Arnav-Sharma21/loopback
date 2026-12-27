import type { Lang } from './run.ts'

export const SNIPPET_PREFIX_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/

// CodeMirror's snippet() reads every ${...} and #{...} as a field, so a Ruby "#{x}" or a JS `${x}` would lose its braces.
// Keep only numbered tab stops (${1}, ${1:text}, ${0}) as fields and escape every other brace, which CodeMirror turns
// back into a plain one. With no tab stops, a ${0} at the end leaves the caret after the inserted text.
export function snippetTemplate(body: string): string {
  const parts = body.split(/(\$\{\d+(?::[^{}\r\n]*)?\})/)
  const escaped = parts.map((p, i) => (i % 2 ? p : p.replace(/[{}]/g, '\\$&'))).join('')
  return parts.length > 1 ? escaped : escaped + '${0}'
}

export type Snippet = {
  id: string
  prefix: string
  title: string
  desc: string
  tag: string
  code: Record<Lang, string>
}

export type CustomSnippet = {
  id: string
  prefix: string
  title: string
  lang: Lang
  code: string
}

export const SNIPPETS: Snippet[] = [
  {
    id: 'testcase-loop',
    prefix: 'tloop',
    title: 'Multi-Testcase Loop',
    desc: 'Read t cases and call solve()',
    tag: 'I/O',
    code: {
      cpp: `void solve() {
    \${0}
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int t = 1;
    if (cin >> t) {
        while (t--) solve();
    }
}
`,
      c: `void solve(void) {
    \${0}
}

int main(void) {
    int t = 1;
    if (scanf("%d", &t) == 1) {
        while (t--) solve();
    }
    return 0;
}
`,
      java: `static void solve(BufferedReader br) throws IOException {
    \${0}
}
// Inside main():
// int t = Integer.parseInt(br.readLine().trim());
// while (t-- > 0) solve(br);
`,
      python: `def solve():
    \${1:pass}

t = int(input())
for _ in range(t):
    solve()
\${0}`,
      js: `function solve() {
    \${0}
}

const t = Number(input());
for (let tc = 0; tc < t; tc++) solve();
`,
      ts: `function solve(): void {
    \${0}
}

const t = Number(input()!);
for (let tc = 0; tc < t; tc++) solve();
`,
      go: `func solve(reader *bufio.Reader) {
	\${0}
}

// Inside main():
// var t int
// fmt.Fscan(reader, &t)
// for ; t > 0; t-- { solve(reader) }
`,
      ruby: `def solve
  \${0}
end

t = gets.to_i
t.times { solve }
`,
      php: `function solve(): void {
    \${0}
}

$t = intval(trim(fgets(STDIN)));
for ($tc = 0; $tc < $t; $tc++) {
    solve();
}
`,
    },
  },
  {
    id: 'modpow',
    prefix: 'binpow',
    title: 'Modular Power (binpow)',
    desc: 'Fast a^b mod 10^9 + 7',
    tag: 'Math',
    code: {
      cpp: `long long modpow(long long a, long long b, long long m = \${1:1000000007LL}) {
    long long res = 1 % m;
    a %= m;
    while (b > 0) {
        if (b & 1) res = res * a % m;
        a = a * a % m;
        b >>= 1;
    }
    return res;
}
\${0}`,
      c: `long long modpow(long long a, long long b, long long m) {
    long long res = 1 % m;
    a %= m;
    while (b > 0) {
        if (b & 1LL) res = res * a % m;
        a = a * a % m;
        b >>= 1;
    }
    return res;
}
\${0}`,
      java: `static long modPow(long a, long b, long m) {
    long res = 1 % m;
    for (a %= m; b > 0; b >>= 1, a = a * a % m) {
        if ((b & 1L) == 1L) res = res * a % m;
    }
    return res;
}
\${0}`,
      python: `def modpow(a, b, m=\${1:10**9 + 7}):
    return pow(a, b, m)
\${0}`,
      js: `function modPow(a, b, m = \${1:1000000007n}) {
    let res = 1n % m;
    a %= m;
    while (b > 0n) {
        if (b & 1n) res = (res * a) % m;
        a = (a * a) % m;
        b >>= 1n;
    }
    return res;
}
\${0}`,
      ts: `function modPow(a: bigint, b: bigint, m: bigint = \${1:1000000007n}): bigint {
    let res = 1n % m;
    a %= m;
    while (b > 0n) {
        if (b & 1n) res = (res * a) % m;
        a = (a * a) % m;
        b >>= 1n;
    }
    return res;
}
\${0}`,
      go: `func modPow(a, b, m int64) int64 {
	res := int64(1) % m
	a %= m
	for b > 0 {
		if b&1 == 1 {
			res = res * a % m
		}
		a = a * a % m
		b >>= 1
	}
	return res
}
\${0}`,
      ruby: `def modpow(a, b, m = \${1:1_000_000_007})
  a.pow(b, m)
end
\${0}`,
      php: `function modPow(int $a, int $b, int $m = \${1:1000000007}): int {
    $res = 1 % $m;
    $a %= $m;
    while ($b > 0) {
        if ($b & 1) $res = ($res * $a) % $m;
        $a = ($a * $a) % $m;
        $b >>= 1;
    }
    return $res;
}
\${0}`,
    },
  },
  {
    id: 'binary-search',
    prefix: 'bsearch',
    title: 'Binary Search',
    desc: 'First true monotonic [lo, hi]',
    tag: 'Search',
    code: {
      cpp: `long long lo = \${1:0}, hi = \${2:n - 1}, ans = -1;
while (lo <= hi) {
    long long mid = lo + (hi - lo) / 2;
    if (\${3:ok(mid)}) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
\${0}`,
      c: `long long lo = \${1:0}, hi = \${2:n - 1}, ans = -1;
while (lo <= hi) {
    long long mid = lo + (hi - lo) / 2;
    if (\${3:ok(mid)}) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
\${0}`,
      java: `long lo = \${1:0}, hi = \${2:n - 1}, ans = -1;
while (lo <= hi) {
    long mid = lo + (hi - lo) / 2;
    if (\${3:ok(mid)}) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
\${0}`,
      python: `lo, hi, ans = \${1:0}, \${2:n - 1}, -1
while lo <= hi:
    mid = (lo + hi) // 2
    if \${3:ok(mid)}:
        ans = mid
        hi = mid - 1
    else:
        lo = mid + 1
\${0}`,
      js: `let lo = \${1:0}, hi = \${2:n - 1}, ans = -1;
while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (\${3:ok(mid)}) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
\${0}`,
      ts: `let lo = \${1:0}, hi = \${2:n - 1}, ans = -1;
while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (\${3:ok(mid)}) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
\${0}`,
      go: `lo, hi, ans := \${1:0}, \${2:n-1}, -1
for lo <= hi {
	mid := lo + (hi-lo)/2
	if \${3:ok(mid)} {
		ans = mid
		hi = mid - 1
	} else {
		lo = mid + 1
	}
}
\${0}`,
      ruby: `lo = \${1:0}
hi = \${2:n - 1}
ans = -1
while lo <= hi
  mid = (lo + hi) / 2
  if \${3:ok(mid)}
    ans = mid
    hi = mid - 1
  else
    lo = mid + 1
  end
end
\${0}`,
      php: `$lo = \${1:0}; $hi = \${2:$n - 1}; $ans = -1;
while ($lo <= $hi) {
    $mid = intdiv($lo + $hi, 2);
    if (\${3:ok($mid)}) { $ans = $mid; $hi = $mid - 1; }
    else $lo = $mid + 1;
}
\${0}`,
    },
  },
  {
    id: 'dsu',
    prefix: 'dsu',
    title: 'Disjoint Set Union (DSU)',
    desc: 'Path compression + union by size',
    tag: 'Graph',
    code: {
      cpp: `struct DSU {
    vector<int> p, sz;
    DSU(int n) : p(n), sz(n, 1) { iota(p.begin(), p.end(), 0); }
    int find(int x) { return p[x] == x ? x : p[x] = find(p[x]); }
    bool unite(int a, int b) {
        a = find(a); b = find(b);
        if (a == b) return false;
        if (sz[a] < sz[b]) swap(a, b);
        p[b] = a; sz[a] += sz[b];
        return true;
    }
};
\${0}`,
      c: `#include <stdlib.h>

typedef struct { int *p, *sz; } DSU;

DSU dsu_create(int n) {
    DSU d = { malloc(n * sizeof(int)), malloc(n * sizeof(int)) };
    for (int i = 0; i < n; i++) { d.p[i] = i; d.sz[i] = 1; }
    return d;
}
int dsu_find(DSU *d, int x) {
    while (d->p[x] != x) { d->p[x] = d->p[d->p[x]]; x = d->p[x]; }
    return x;
}
int dsu_unite(DSU *d, int a, int b) {
    a = dsu_find(d, a); b = dsu_find(d, b);
    if (a == b) return 0;
    if (d->sz[a] < d->sz[b]) { int t = a; a = b; b = t; }
    d->p[b] = a; d->sz[a] += d->sz[b];
    return 1;
}
\${0}`,
      java: `static class DSU {
    int[] p, sz;
    DSU(int n) {
        p = new int[n]; sz = new int[n];
        for (int i = 0; i < n; i++) { p[i] = i; sz[i] = 1; }
    }
    int find(int x) { return p[x] == x ? x : (p[x] = find(p[x])); }
    boolean unite(int a, int b) {
        a = find(a); b = find(b);
        if (a == b) return false;
        if (sz[a] < sz[b]) { int t = a; a = b; b = t; }
        p[b] = a; sz[a] += sz[b];
        return true;
    }
}
\${0}`,
      python: `class DSU:
    def __init__(self, n):
        self.p = list(range(n))
        self.sz = [1] * n

    def find(self, x):
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def unite(self, a, b):
        a, b = self.find(a), self.find(b)
        if a == b:
            return False
        if self.sz[a] < self.sz[b]:
            a, b = b, a
        self.p[b] = a
        self.sz[a] += self.sz[b]
        return True
\${0}`,
      js: `class DSU {
    constructor(n) {
        this.p = Array.from({ length: n }, (_, i) => i);
        this.sz = new Int32Array(n).fill(1);
    }
    find(x) {
        while (this.p[x] !== x) { this.p[x] = this.p[this.p[x]]; x = this.p[x]; }
        return x;
    }
    unite(a, b) {
        a = this.find(a); b = this.find(b);
        if (a === b) return false;
        if (this.sz[a] < this.sz[b]) [a, b] = [b, a];
        this.p[b] = a; this.sz[a] += this.sz[b];
        return true;
    }
}
\${0}`,
      ts: `class DSU {
    p: number[];
    sz: Int32Array;
    constructor(n: number) {
        this.p = Array.from({ length: n }, (_, i) => i);
        this.sz = new Int32Array(n).fill(1);
    }
    find(x: number): number {
        while (this.p[x] !== x) { this.p[x] = this.p[this.p[x]]; x = this.p[x]; }
        return x;
    }
    unite(a: number, b: number): boolean {
        a = this.find(a); b = this.find(b);
        if (a === b) return false;
        if (this.sz[a] < this.sz[b]) [a, b] = [b, a];
        this.p[b] = a; this.sz[a] += this.sz[b];
        return true;
    }
}
\${0}`,
      go: `type DSU struct {
	p, sz []int
}

func NewDSU(n int) *DSU {
	p, sz := make([]int, n), make([]int, n)
	for i := 0; i < n; i++ {
		p[i], sz[i] = i, 1
	}
	return &DSU{p, sz}
}

func (d *DSU) Find(x int) int {
	for d.p[x] != x {
		d.p[x] = d.p[d.p[x]]
		x = d.p[x]
	}
	return x
}

func (d *DSU) Unite(a, b int) bool {
	a, b = d.Find(a), d.Find(b)
	if a == b {
		return false
	}
	if d.sz[a] < d.sz[b] {
		a, b = b, a
	}
	d.p[b] = a
	d.sz[a] += d.sz[b]
	return true
}
\${0}`,
      ruby: `class DSU
  def initialize(n)
    @p = (0...n).to_a
    @sz = Array.new(n, 1)
  end

  def find(x)
    while @p[x] != x
      @p[x] = @p[@p[x]]
      x = @p[x]
    end
    x
  end

  def unite(a, b)
    a, b = find(a), find(b)
    return false if a == b
    a, b = b, a if @sz[a] < @sz[b]
    @p[b] = a
    @sz[a] += @sz[b]
    true
  end
end
\${0}`,
      php: `class DSU {
    private array $p;
    private array $sz;
    public function __construct(int $n) {
        $this->p = range(0, $n - 1);
        $this->sz = array_fill(0, $n, 1);
    }
    public function find(int $x): int {
        while ($this->p[$x] !== $x) {
            $this->p[$x] = $this->p[$this->p[$x]];
            $x = $this->p[$x];
        }
        return $x;
    }
    public function unite(int $a, int $b): bool {
        $a = $this->find($a); $b = $this->find($b);
        if ($a === $b) return false;
        if ($this->sz[$a] < $this->sz[$b]) [$a, $b] = [$b, $a];
        $this->p[$b] = $a; $this->sz[$a] += $this->sz[$b];
        return true;
    }
}
\${0}`,
    },
  },
  {
    id: 'bfs',
    prefix: 'bfs',
    title: 'BFS Shortest Path',
    desc: 'Unweighted graph dist[] from src',
    tag: 'Graph',
    code: {
      cpp: `vector<int> dist(\${1:n}, -1);
queue<int> q;
dist[\${2:src}] = 0; q.push(\${2:src});
while (!q.empty()) {
    int u = q.front(); q.pop();
    for (int v : \${3:adj}[u]) {
        if (dist[v] == -1) { dist[v] = dist[u] + 1; q.push(v); }
    }
}
\${0}`,
      c: `int dist[\${1:n}], q[\${1:n}];
for (int i = 0; i < \${1:n}; i++) dist[i] = -1;
int head = 0, tail = 0;
dist[\${2:src}] = 0; q[tail++] = \${2:src};
while (head < tail) {
    int u = q[head++];
    for (int i = 0; i < deg[u]; i++) {
        int v = \${3:adj}[u][i];
        if (dist[v] == -1) { dist[v] = dist[u] + 1; q[tail++] = v; }
    }
}
\${0}`,
      java: `int[] dist = new int[\${1:n}];
Arrays.fill(dist, -1);
ArrayDeque<Integer> q = new ArrayDeque<>();
dist[\${2:src}] = 0; q.add(\${2:src});
while (!q.isEmpty()) {
    int u = q.poll();
    for (int v : \${3:adj}.get(u)) {
        if (dist[v] == -1) { dist[v] = dist[u] + 1; q.add(v); }
    }
}
\${0}`,
      python: `from collections import deque

dist = [-1] * \${1:n}
dist[\${2:src}] = 0
q = deque([\${2:src}])
while q:
    u = q.popleft()
    for v in \${3:adj}[u]:
        if dist[v] == -1:
            dist[v] = dist[u] + 1
            q.append(v)
\${0}`,
      js: `const dist = new Int32Array(\${1:n}).fill(-1);
const q = [\${2:src}];
dist[\${2:src}] = 0;
for (let head = 0; head < q.length; head++) {
    const u = q[head];
    for (const v of \${3:adj}[u]) {
        if (dist[v] === -1) { dist[v] = dist[u] + 1; q.push(v); }
    }
}
\${0}`,
      ts: `const dist = new Int32Array(\${1:n}).fill(-1);
const q: number[] = [\${2:src}];
dist[\${2:src}] = 0;
for (let head = 0; head < q.length; head++) {
    const u = q[head];
    for (const v of \${3:adj}[u]) {
        if (dist[v] === -1) { dist[v] = dist[u] + 1; q.push(v); }
    }
}
\${0}`,
      go: `dist := make([]int, \${1:n})
for i := range dist {
	dist[i] = -1
}
dist[\${2:src}] = 0
q := []int{\${2:src}}
for head := 0; head < len(q); head++ {
	u := q[head]
	for _, v := range \${3:adj}[u] {
		if dist[v] == -1 {
			dist[v] = dist[u] + 1
			q = append(q, v)
		}
	}
}
\${0}`,
      ruby: `dist = Array.new(\${1:n}, -1)
dist[\${2:src}] = 0
q = [\${2:src}]
head = 0
while head < q.length
  u = q[head]
  head += 1
  \${3:adj}[u].each do |v|
    next unless dist[v] == -1
    dist[v] = dist[u] + 1
    q << v
  end
end
\${0}`,
      php: `$dist = array_fill(0, \${1:$n}, -1);
$dist[\${2:$src}] = 0;
$q = [\${2:$src}];
for ($head = 0; $head < count($q); $head++) {
    $u = $q[$head];
    foreach (\${3:$adj}[$u] as $v) {
        if ($dist[$v] === -1) {
            $dist[$v] = $dist[$u] + 1;
            $q[] = $v;
        }
    }
}
\${0}`,
    },
  },
]
