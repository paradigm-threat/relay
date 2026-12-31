// Exact 31-wide running medians along time and frequency (scipy.ndimage median_filter, mode="reflect").
#include <algorithm>
#include <cstring>
#include <vector>
static const int K = 31, H = 15;
static void line(const float* x, long n, long step, float* out) {
  float w[K]; auto at = [&](long i) { while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - i - 1; return x[i * step]; };
  for (int i = 0; i < K; ++i) w[i] = at(i - H);
  std::sort(w, w + K);
  for (long i = 0;; ++i) {
    out[i * step] = w[H];
    if (i + 1 >= n) return;
    float gone = at(i - H), add = at(i + H + 1);
    int p = std::lower_bound(w, w + K, gone) - w;
    while (p + 1 < K && w[p + 1] < add) { w[p] = w[p + 1]; ++p; }
    while (p > 0 && w[p - 1] > add) { w[p] = w[p - 1]; --p; }
    w[p] = add;
  }
}
extern "C" void med_time(const float* x, long rows, long cols, float* out) { for (long r = 0; r < rows; ++r) line(x + r * cols, cols, 1, out + r * cols); }
extern "C" void med_freq(const float* x, long rows, long cols, float* out) {
  std::vector<float> t(rows * cols), o(rows * cols);
  for (long r = 0; r < rows; ++r) for (long c = 0; c < cols; ++c) t[c * rows + r] = x[r * cols + c];
  for (long c = 0; c < cols; ++c) line(&t[c * rows], rows, 1, &o[c * rows]);
  for (long r = 0; r < rows; ++r) for (long c = 0; c < cols; ++c) out[r * cols + c] = o[c * rows + r];
}
