import type { Lang } from './run.ts'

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
    
}

int main(void) {
    int t = 1;
    if (scanf("%d", &t) == 1) {
        while (t--) solve();
    }
    return 0;
}
`,
      java: `static void solve(FastScanner fs) throws Exception {
    
}
// Inside main():
// int t = fs.nextInt();
// while (t-- > 0) solve(fs);
`,
      python: `def solve():
    pass

t = int(input())
for _ in range(t):
    solve()
`,
      js: `function solve() {
    
}

const t = Number(input());
for (let tc = 0; tc < t; tc++) solve();
`,
      ts: `function solve(): void {
    
}

const t = Number(input()!);
for (let tc = 0; tc < t; tc++) solve();
`,
      go: `func solve(reader *bufio.Reader) {
	
}

// Inside main():
// var t int
// fmt.Fscan(reader, &t)
// for ; t > 0; t-- { solve(reader) }
`,
      ruby: `def solve
  
end

t = gets.to_i
t.times { solve }
`,
      php: `function solve(): void {
    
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
      cpp: `long long modpow(long long a, long long b, long long m = 1000000007LL) {
    long long res = 1 % m;
    a %= m;
    while (b > 0) {
        if (b & 1) res = res * a % m;
        a = a * a % m;
        b >>= 1;
    }
    return res;
}
`,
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
`,
      java: `static long modPow(long a, long b, long m) {
    long res = 1 % m;
    for (a %= m; b > 0; b >>= 1, a = a * a % m) {
        if ((b & 1L) == 1L) res = res * a % m;
    }
    return res;
}
`,
      python: `def modpow(a, b, m=10**9 + 7):
    return pow(a, b, m)
`,
      js: `function modPow(a, b, m = 1000000007n) {
    let res = 1n % m;
    a %= m;
    while (b > 0n) {
        if (b & 1n) res = (res * a) % m;
        a = (a * a) % m;
        b >>= 1n;
    }
    return res;
}
`,
      ts: `function modPow(a: bigint, b: bigint, m: bigint = 1000000007n): bigint {
    let res = 1n % m;
    a %= m;
    while (b > 0n) {
        if (b & 1n) res = (res * a) % m;
        a = (a * a) % m;
        b >>= 1n;
    }
    return res;
}
`,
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
`,
      ruby: `def modpow(a, b, m = 1_000_000_007)
  a.pow(b, m)
end
`,
      php: `function modPow(int $a, int $b, int $m = 1000000007): int {
    $res = 1 % $m;
    $a %= $m;
    while ($b > 0) {
        if ($b & 1) $res = ($res * $a) % $m;
        $a = ($a * $a) % $m;
        $b >>= 1;
    }
    return $res;
}
`,
    },
  },
  {
    id: 'binary-search',
    prefix: 'bsearch',
    title: 'Binary Search',
    desc: 'First true monotonic [lo, hi]',
    tag: 'Search',
    code: {
      cpp: `long long lo = 0, hi = n - 1, ans = -1;
while (lo <= hi) {
    long long mid = lo + (hi - lo) / 2;
    if (ok(mid)) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
`,
      c: `long long lo = 0, hi = n - 1, ans = -1;
while (lo <= hi) {
    long long mid = lo + (hi - lo) / 2;
    if (ok(mid)) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
`,
      java: `long lo = 0, hi = n - 1, ans = -1;
while (lo <= hi) {
    long mid = lo + (hi - lo) / 2;
    if (ok(mid)) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
`,
      python: `lo, hi, ans = 0, n - 1, -1
while lo <= hi:
    mid = (lo + hi) // 2
    if ok(mid):
        ans = mid
        hi = mid - 1
    else:
        lo = mid + 1
`,
      js: `let lo = 0, hi = n - 1, ans = -1;
while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(mid)) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
`,
      ts: `let lo = 0, hi = n - 1, ans = -1;
while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(mid)) { ans = mid; hi = mid - 1; }
    else lo = mid + 1;
}
`,
      go: `lo, hi, ans := 0, n-1, -1
for lo <= hi {
	mid := lo + (hi-lo)/2
	if ok(mid) {
		ans = mid
		hi = mid - 1
	} else {
		lo = mid + 1
	}
}
`,
      ruby: `lo = 0
hi = n - 1
ans = -1
while lo <= hi
  mid = (lo + hi) / 2
  if ok(mid)
    ans = mid
    hi = mid - 1
  else
    lo = mid + 1
  end
end
`,
      php: `$lo = 0; $hi = $n - 1; $ans = -1;
while ($lo <= $hi) {
    $mid = intdiv($lo + $hi, 2);
    if (ok($mid)) { $ans = $mid; $hi = $mid - 1; }
    else $lo = $mid + 1;
}
`,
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
`,
      c: `typedef struct { int *p, *sz; } DSU;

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
`,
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
`,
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
`,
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
`,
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
`,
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
`,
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
`,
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
`,
    },
  },
  {
    id: 'bfs',
    prefix: 'bfs',
    title: 'BFS Shortest Path',
    desc: 'Unweighted graph dist[] from src',
    tag: 'Graph',
    code: {
      cpp: `vector<int> dist(n, -1);
queue<int> q;
dist[src] = 0; q.push(src);
while (!q.empty()) {
    int u = q.front(); q.pop();
    for (int v : adj[u]) {
        if (dist[v] == -1) { dist[v] = dist[u] + 1; q.push(v); }
    }
}
`,
      c: `int *dist = malloc(n * sizeof(int));
int *q = malloc(n * sizeof(int));
for (int i = 0; i < n; i++) dist[i] = -1;
int head = 0, tail = 0;
dist[src] = 0; q[tail++] = src;
while (head < tail) {
    int u = q[head++];
    for (int i = 0; i < deg[u]; i++) {
        int v = adj[u][i];
        if (dist[v] == -1) { dist[v] = dist[u] + 1; q[tail++] = v; }
    }
}
`,
      java: `int[] dist = new int[n];
Arrays.fill(dist, -1);
ArrayDeque<Integer> q = new ArrayDeque<>();
dist[src] = 0; q.add(src);
while (!q.isEmpty()) {
    int u = q.poll();
    for (int v : adj.get(u)) {
        if (dist[v] == -1) { dist[v] = dist[u] + 1; q.add(v); }
    }
}
`,
      python: `from collections import deque

dist = [-1] * n
dist[src] = 0
q = deque([src])
while q:
    u = q.popleft()
    for v in adj[u]:
        if dist[v] == -1:
            dist[v] = dist[u] + 1
            q.append(v)
`,
      js: `const dist = new Int32Array(n).fill(-1);
const q = [src];
dist[src] = 0;
for (let head = 0; head < q.length; head++) {
    const u = q[head];
    for (const v of adj[u]) {
        if (dist[v] === -1) { dist[v] = dist[u] + 1; q.push(v); }
    }
}
`,
      ts: `const dist = new Int32Array(n).fill(-1);
const q: number[] = [src];
dist[src] = 0;
for (let head = 0; head < q.length; head++) {
    const u = q[head];
    for (const v of adj[u]) {
        if (dist[v] === -1) { dist[v] = dist[u] + 1; q.push(v); }
    }
}
`,
      go: `dist := make([]int, n)
for i := range dist {
	dist[i] = -1
}
dist[src] = 0
q := []int{src}
for head := 0; head < len(q); head++ {
	u := q[head]
	for _, v := range adj[u] {
		if dist[v] == -1 {
			dist[v] = dist[u] + 1
			q = append(q, v)
		}
	}
}
`,
      ruby: `dist = Array.new(n, -1)
dist[src] = 0
q = [src]
head = 0
while head < q.length
  u = q[head]
  head += 1
  adj[u].each do |v|
    next unless dist[v] == -1
    dist[v] = dist[u] + 1
    q << v
  end
end
`,
      php: `$dist = array_fill(0, $n, -1);
$dist[$src] = 0;
$q = [$src];
for ($head = 0; $head < count($q); $head++) {
    $u = $q[$head];
    foreach ($adj[$u] as $v) {
        if ($dist[$v] === -1) {
            $dist[$v] = $dist[$u] + 1;
            $q[] = $v;
        }
    }
}
`,
    },
  },
]
