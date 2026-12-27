# TLS report (NET-09, NFR-SEC-04)

**Requirement:** NFR-SEC-04 (Must): all traffic from clients shall be encrypted with TLS 1.2 or higher; weak protocols disabled. Test: testssl.sh.

**Result: PASS.** Only TLS 1.2 and TLS 1.3 are offered, only strong ciphers with forward secrecy, and no known TLS vulnerability was found. The only finding is the self-signed certificate, which is expected on the laptop setup (SRS A-02).

## How it was tested

| | |
|---|---|
| Date | 22 Dec 2026 |
| Target | `https://localhost` (gateway, `nginx:stable-alpine`, full stack with `docker compose up -d`) |
| Machine | Team laptop (Windows 11, WSL2 Ubuntu 24.04, Docker) |
| Tool | [testssl.sh](https://github.com/testssl/testssl.sh) (latest from GitHub) |
| Command | `testssl.sh --quiet --color 0 --warnings batch --logfile testssl.log https://localhost` |
| Full output | [`testssl-localhost.log`](testssl-localhost.log) |

## Results

| Check | Result |
|---|---|
| SSLv2, SSLv3 | not offered (OK) |
| TLS 1.0, TLS 1.1 | not offered |
| TLS 1.2 | offered (OK) |
| TLS 1.3 | offered (OK) |
| HTTP/2 (ALPN) | h2, http/1.1 offered |
| NULL, anonymous, export, LOW (DES, RC4, MD5) ciphers | not offered (OK) |
| 3DES / IDEA, obsolete CBC ciphers | not offered |
| Ciphers offered | TLS 1.2: ECDHE-RSA-AES256-GCM-SHA384, ECDHE-RSA-CHACHA20-POLY1305, ECDHE-RSA-AES128-GCM-SHA256. TLS 1.3: AES-256-GCM, CHACHA20-POLY1305, AES-128-GCM |
| Forward secrecy | offered for every cipher (OK); key exchange groups include X25519 and X25519MLKEM768 |
| Certificate | RSA 2048, SHA256 with RSA, SAN `localhost` and `127.0.0.1`, valid until 15 Dec 2027 |
| Chain of trust | **NOT ok (self-signed)**: expected on the laptop, see below |
| HSTS | 365 days (OK) |
| Security headers | CSP, X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy, Permissions-Policy |
| Server banner | `nginx` (no version, `server_tokens off`) |

### Vulnerabilities

All **not vulnerable**: Heartbleed, CCS, Ticketbleed, Opossum, ROBOT, secure renegotiation (supported), client-initiated renegotiation, CRIME, BREACH (no HTTP compression), POODLE, TLS_FALLBACK_SCSV (no protocol below TLS 1.2), SWEET32, FREAK, DROWN, LOGJAM, BEAST, LUCKY13, Winshock, RC4.

### Client simulations

Current browsers and clients connect with TLS 1.3 (Chrome, Edge, Firefox, Safari, Android 9 and later, Java 8u442 and later, OpenSSL 1.1.1 and later) or TLS 1.2 (Android 7 to 8.1, IE 11 on Windows 10, Edge 15, OpenSSL 1.0.2, Apple Mail). Only obsolete clients cannot connect: IE 8 to 11 on Windows 7 and 8.1, IE 11 on Windows Phone 8.1, and Java 7u25. That is expected, because they do not support TLS 1.2 with these ciphers.

## Findings

| # | Finding | Severity | Action |
|---|---|---|---|
| 1 | Self-signed certificate: chain of trust not OK, so testssl.sh caps the grade at **T** | Expected on the laptop (SRS A-02) | With a public domain, use a Let's Encrypt certificate (SRS 3.2); the grade cap then goes away. Nothing else in the TLS setup needs to change. |
| 2 | No OCSP or CRL URI, no OCSP stapling | Info | Comes from the self-signed certificate. A Let's Encrypt certificate includes OCSP information. |

The gateway settings behind these results are in `gateway/nginx.conf`: `ssl_protocols TLSv1.2 TLSv1.3`, an ECDHE + AEAD cipher list, HSTS and `server_tokens off` (NET-01, NET-05).
