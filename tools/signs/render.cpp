// Einfacher CPU-Rasterizer für 3D-Gaussian-Splats (PLY), mit Tiefenbild.
// Aufruf: render splat.ply jobs.txt
// jobs.txt je Zeile: ausgabepraefix W H hfov_deg  ex ey ez  tx ty tz
// Ausgabe: <praefix>.ppm (Farbe), <praefix>.depth (float32, Tiefe bei Deckung 0.5, 0 = leer)
// Koordinaten: Splat-System, y nach unten.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

struct G { float p[3], cov[6], a, sh[48]; };
struct P { float z, u, v, ia, ib, ic, a, r, g, b; int x0, x1, y0, y1; };

int main(int argc, char** argv) {
  if (argc < 3) { fprintf(stderr, "render splat.ply jobs.txt\n"); return 1; }
  std::ifstream f(argv[1], std::ios::binary);
  std::string line; std::vector<std::string> props; size_t n = 0;
  while (std::getline(f, line) && line != "end_header") {
    std::istringstream s(line); std::string a, b, c; s >> a >> b >> c;
    if (a == "element" && b == "vertex") n = std::stoull(c);
    if (a == "property") props.push_back(c);
  }
  auto idx = [&](const std::string& k) { for (size_t i = 0; i < props.size(); i++) if (props[i] == k) return (int)i; fprintf(stderr, "fehlt %s\n", k.c_str()); exit(1); };
  int ix = idx("x"), ir = idx("rot_0"), is = idx("scale_0"), io = idx("opacity"), idc = idx("f_dc_0"), ire = idx("f_rest_0");
  std::vector<G> gs(n); std::vector<float> row(props.size());
  for (size_t i = 0; i < n; i++) {
    f.read((char*)row.data(), row.size() * 4);
    G& g = gs[i];
    for (int k = 0; k < 3; k++) g.p[k] = row[ix + k];
    float w = row[ir], x = row[ir + 1], y = row[ir + 2], z = row[ir + 3], l = std::sqrt(w*w+x*x+y*y+z*z);
    w /= l; x /= l; y /= l; z /= l;
    float R[9] = {1-2*(y*y+z*z), 2*(x*y-w*z), 2*(x*z+w*y), 2*(x*y+w*z), 1-2*(x*x+z*z), 2*(y*z-w*x), 2*(x*z-w*y), 2*(y*z+w*x), 1-2*(x*x+y*y)};
    float s[3]; for (int k = 0; k < 3; k++) { s[k] = std::exp(row[is + k]); s[k] *= s[k]; }
    int c = 0; for (int r = 0; r < 3; r++) for (int q = r; q < 3; q++) g.cov[c++] = R[r*3]*s[0]*R[q*3] + R[r*3+1]*s[1]*R[q*3+1] + R[r*3+2]*s[2]*R[q*3+2];
    g.a = 1.f / (1.f + std::exp(-row[io]));
    for (int ch = 0; ch < 3; ch++) { g.sh[ch*16] = row[idc + ch]; for (int k = 0; k < 15; k++) g.sh[ch*16 + 1 + k] = row[ire + ch*15 + k]; }
  }
  std::ifstream jobs(argv[2]);
  std::string out; int W, H; float fov, e[3], t[3];
  while (jobs >> out >> W >> H >> fov >> e[0] >> e[1] >> e[2] >> t[0] >> t[1] >> t[2]) {
    auto norm = [](float* v) { float l = std::sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]); for (int k=0;k<3;k++) v[k]/=l; };
    float fw[3] = {t[0]-e[0], t[1]-e[1], t[2]-e[2]}; norm(fw);
    float down[3] = {0, 1, 0};
    float rt[3] = {down[1]*fw[2]-down[2]*fw[1], down[2]*fw[0]-down[0]*fw[2], down[0]*fw[1]-down[1]*fw[0]}; norm(rt);
    float dn[3] = {fw[1]*rt[2]-fw[2]*rt[1], fw[2]*rt[0]-fw[0]*rt[2], fw[0]*rt[1]-fw[1]*rt[0]};
    float foc = 0.5f * W / std::tan(fov * 3.14159265f / 360.f), cx = W * 0.5f, cy = H * 0.5f;
    std::vector<P> ps; ps.reserve(n / 2);
    for (size_t i = 0; i < n; i++) {
      const G& g = gs[i];
      float d[3] = {g.p[0]-e[0], g.p[1]-e[1], g.p[2]-e[2]};
      float X = d[0]*rt[0]+d[1]*rt[1]+d[2]*rt[2], Y = d[0]*dn[0]+d[1]*dn[1]+d[2]*dn[2], Z = d[0]*fw[0]+d[1]*fw[1]+d[2]*fw[2];
      if (Z < 0.2f || g.a < 0.004f) continue;
      float u = cx + foc*X/Z, v = cy + foc*Y/Z;
      if (u < -W || u > 2*W || v < -H || v > 2*H) continue;
      float J0[3], J1[3];
      for (int k = 0; k < 3; k++) { J0[k] = foc/Z*rt[k] - foc*X/(Z*Z)*fw[k]; J1[k] = foc/Z*dn[k] - foc*Y/(Z*Z)*fw[k]; }
      const float* c = g.cov;
      auto mul = [&](const float* a, const float* b) {
        float m0 = c[0]*b[0]+c[1]*b[1]+c[2]*b[2], m1 = c[1]*b[0]+c[3]*b[1]+c[4]*b[2], m2 = c[2]*b[0]+c[4]*b[1]+c[5]*b[2];
        return a[0]*m0+a[1]*m1+a[2]*m2; };
      float A = mul(J0,J0) + 0.25f, B = mul(J0,J1), C = mul(J1,J1) + 0.25f;
      float det = A*C - B*B; if (det <= 0) continue;
      float rx = std::min(3*std::sqrt(A), 600.f), ry = std::min(3*std::sqrt(C), 600.f);
      P p; p.x0 = std::max(0, (int)std::floor(u-rx)); p.x1 = std::min(W-1, (int)std::ceil(u+rx));
      p.y0 = std::max(0, (int)std::floor(v-ry)); p.y1 = std::min(H-1, (int)std::ceil(v+ry));
      if (p.x0 > p.x1 || p.y0 > p.y1) continue;
      p.z = Z; p.u = u; p.v = v; p.ia = C/det; p.ib = -B/det; p.ic = A/det; p.a = g.a;
      float dl = std::sqrt(d[0]*d[0]+d[1]*d[1]+d[2]*d[2]), x = d[0]/dl, y = d[1]/dl, z = d[2]/dl;
      float b[16] = {0.28209479f, -0.48860251f*y, 0.48860251f*z, -0.48860251f*x,
        1.09254843f*x*y, -1.09254843f*y*z, 0.31539157f*(3*z*z-1), -1.09254843f*x*z, 0.54627421f*(x*x-y*y),
        -0.59004359f*y*(3*x*x-y*y), 2.89061144f*x*y*z, -0.45704580f*y*(5*z*z-1), 0.37317633f*z*(5*z*z-3),
        -0.45704580f*x*(5*z*z-1), 1.44530572f*z*(x*x-y*y), -0.59004359f*x*(x*x-3*y*y)};
      float col[3]; for (int ch = 0; ch < 3; ch++) { float s = 0.5f; for (int k = 0; k < 16; k++) s += b[k]*g.sh[ch*16+k]; col[ch] = std::min(1.f, std::max(0.f, s)); }
      p.r = col[0]; p.g = col[1]; p.b = col[2]; ps.push_back(p);
    }
    std::sort(ps.begin(), ps.end(), [](const P& a, const P& b) { return a.z < b.z; });
    const int T = 64; int tw = (W+T-1)/T, th = (H+T-1)/T;
    std::vector<std::vector<int>> bins(tw*th);
    for (int i = 0; i < (int)ps.size(); i++) for (int y = ps[i].y0/T; y <= ps[i].y1/T; y++) for (int x = ps[i].x0/T; x <= ps[i].x1/T; x++) bins[y*tw+x].push_back(i);
    std::vector<unsigned char> img(W*H*3, 0); std::vector<float> dep(W*H, 0.f);
    std::atomic<int> next{0};
    auto work = [&]() {
      int b;
      while ((b = next++) < tw*th) {
        int ox = (b%tw)*T, oy = (b/tw)*T;
        float acc[T*T], c[T*T*3], z[T*T]; std::fill(acc, acc+T*T, 0.f); std::fill(c, c+T*T*3, 0.f); std::fill(z, z+T*T, 0.f);
        int open = std::min(T, W-ox) * std::min(T, H-oy);
        for (int i : bins[b]) {
          if (open <= 0) break;
          const P& p = ps[i];
          for (int y = std::max(p.y0, oy); y <= std::min(p.y1, oy+T-1); y++) {
            float dy = y + 0.5f - p.v;
            for (int x = std::max(p.x0, ox); x <= std::min(p.x1, ox+T-1); x++) {
              int k = (y-oy)*T + (x-ox); if (acc[k] > 0.995f) continue;
              float dx = x + 0.5f - p.u;
              float q = p.ia*dx*dx + 2*p.ib*dx*dy + p.ic*dy*dy; if (q > 9.f) continue;
              float al = p.a * std::exp(-0.5f*q); float wt = (1-acc[k])*al;
              c[k*3] += wt*p.r; c[k*3+1] += wt*p.g; c[k*3+2] += wt*p.b;
              float before = acc[k]; acc[k] += wt;
              if (before < 0.5f && acc[k] >= 0.5f) z[k] = p.z;
              if (acc[k] > 0.995f) open--;
            }
          }
        }
        for (int y = oy; y < std::min(oy+T, H); y++) for (int x = ox; x < std::min(ox+T, W); x++) {
          int k = (y-oy)*T + (x-ox);
          for (int ch = 0; ch < 3; ch++) img[(y*W+x)*3+ch] = (unsigned char)std::min(255.f, c[k*3+ch]*255.f + 0.5f);
          dep[y*W+x] = z[k];
        }
      }
    };
    std::vector<std::thread> th_; for (unsigned i = 0; i < std::thread::hardware_concurrency(); i++) th_.emplace_back(work);
    for (auto& x : th_) x.join();
    FILE* o = fopen((out + ".ppm").c_str(), "wb"); fprintf(o, "P6\n%d %d\n255\n", W, H); fwrite(img.data(), 1, img.size(), o); fclose(o);
    o = fopen((out + ".depth").c_str(), "wb"); fwrite(dep.data(), 4, dep.size(), o); fclose(o);
    fprintf(stderr, "%s ok\n", out.c_str());
  }
}
