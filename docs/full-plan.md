# Blood port and comparison plan

1. Match all Rust commands and version 1 JSON using native Blood. Reuse the same lock location and semantics, validate replay and keep reporting and policy independent of Rust.
2. Exercise both builds with the same CLI tests, cross-language reads, races and handoffs. Compare release latency, peak process RSS and file sizes for a full synthetic lifecycle and larger histories. Each run is limited to ten minutes and zero paid requests.
3. Study primary documentation for useful operator workflows and design a phased roadmap with acceptance tests and explicit limits.
