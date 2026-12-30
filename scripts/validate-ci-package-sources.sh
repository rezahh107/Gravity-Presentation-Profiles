#!/usr/bin/env bash
set -euo pipefail

GPP_SHARED_STAGING_DEPENDENCIES=(
  '.github/actions/stage-host-packages/action.yml'
  'scripts/ci/stage-host-packages.mjs'
  'scripts/release/release-lib.sh'
  'release/compatibility.json'
  'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'
  'tests/repro-evidence-lab/complete-host-installation.php'
  'tests/fixtures/wu21-packages/manifest.json'
)

GPP_BASELINE_INSTALLER_CONSUMERS=(
  '.github/workflows/blocksy-free-inbox-smoke.yml'
  '.github/workflows/p1c-atomic-qualification.yml'
  '.github/workflows/print-utility-ux.yml'
  '.github/workflows/srwf-journey-host-qualification.yml'
  '.github/workflows/srwf-registration-runtime.yml'
  '.github/workflows/srwf-terminal-management-qualification.yml'
  '.github/workflows/wu10-entry-constrained-geometry.yml'
  '.github/workflows/wu18-entry-detail-runtime.yml'
  '.github/workflows/wu19-a4-print-runtime.yml'
  '.github/workflows/wu21-repro-evidence-lab.yml'
  'scripts/release/smoke-zip.sh'
)

GPP_BASELINE_ACTION_WORKFLOWS=(
  '.github/workflows/release.yml:2'
  '.github/workflows/release-recovery.yml:1'
)

gpp_reject_known_invalid_package_sources() {
  local root="${1:-.}"
  local matches
  matches="$(
    grep -RInE \
      --include='*.yml' --include='*.yaml' --include='*.sh' --include='*.php' --include='*.mjs' --include='*.js' \
      '10pDROZVyqELKzSzIiJrOyEWKjxS8r22Q|1Y90nvrxEEfVZqpmxXkQvwJfw4pvKCoPf|1wtlWBiJy4BjCKPoX18Ta5S06Tt3BZmEK' \
      "$root/.github" "$root/scripts" 2>/dev/null \
      | grep -vF "$root/scripts/validate-ci-package-sources.sh:" \
      || true
  )"
  if [[ -n "$matches" ]]; then
    echo "Known invalid historical package source reference remains in CI/runtime-owned sources:" >&2
    echo "$matches" >&2
    return 1
  fi
}

gpp_reject_package_network_fallback_file() {
  local file="$1"
  local matches
  matches="$(grep -En "(curl|wget|gh[[:space:]]+release[[:space:]]+download).*(GF_ZIP|FLOW_ZIP|gravityforms[^[:space:]\"']*\\.zip|gravityflow[^[:space:]\"']*\\.zip)" "$file" || true)"
  if [[ -n "$matches" ]]; then
    echo "Network package fallback/acquisition is forbidden in $file:" >&2
    echo "$matches" >&2
    return 1
  fi
}

# Shared quote-aware shell comment and multi-heredoc FIFO lexer used by both
# plain-script scanning and YAML workflow job auditing (portable across
# mawk, nawk, and gawk).
read -r -d '' GPP_AWK_SHELL_LEXER <<'AWK' || true
function hex_digit_val(ch) {
  return index("0123456789abcdef", tolower(ch)) - 1
}
function oct_digit_val(ch) {
  return index("01234567", ch) - 1
}
function heredoc_reset(    k) {
  hq_head = 1
  hq_tail = 0
  for (k in hq_delim) delete hq_delim[k]
  for (k in hq_strip_tabs) delete hq_strip_tabs[k]
  for (k in hq_is_shell) delete hq_is_shell[k]
}
function strip_shell_comment(s,    i, n, c, in_sq, in_ansic, in_dq) {
  n = length(s); in_sq = 0; in_ansic = 0; in_dq = 0
  for (i = 1; i <= n; i++) {
    c = substr(s, i, 1)
    if (in_sq) {
      if (c == "\047") in_sq = 0
    } else if (in_ansic) {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "\047") in_ansic = 0
    } else if (in_dq) {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "\"") in_dq = 0
    } else {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\047") { in_ansic = 1; i++; continue }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\"") { in_dq = 1; i++; continue }
      if (c == "\047") { in_sq = 1; continue }
      if (c == "\"") { in_dq = 1; continue }
      if (c == "#" && (i == 1 || substr(s, i - 1, 1) ~ /[ \t;|<>()&]/)) {
        return substr(s, 1, i - 1)
      }
    }
  }
  return s
}
function ends_with_unquoted_backslash(s,    i, n, c, in_sq, in_ansic, in_dq) {
  n = length(s); in_sq = 0; in_ansic = 0; in_dq = 0
  for (i = 1; i <= n; i++) {
    c = substr(s, i, 1)
    if (in_sq) {
      if (c == "\047") in_sq = 0
    } else if (in_ansic) {
      if (c == "\\") {
        if (i == n) return 0
        i++; continue
      }
      if (c == "\047") in_ansic = 0
    } else if (in_dq) {
      if (c == "\\") {
        if (i == n) return 1
        i++; continue
      }
      if (c == "\"") in_dq = 0
    } else {
      if (c == "\\") {
        if (i == n) return 1
        i++; continue
      }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\047") { in_ansic = 1; i++; continue }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\"") { in_dq = 1; i++; continue }
      if (c == "\047") { in_sq = 1; continue }
      if (c == "\"") { in_dq = 1; continue }
      if (c == "#" && (i == 1 || substr(s, i - 1, 1) ~ /[ \t;|<>()&]/)) {
        return 0
      }
    }
  }
  return 0
}
function split_shell_segments(s, out_arr, out_piped,    k, i, n, c, c2, in_sq, in_ansic, in_dq, start, seg_count, seg, prev_was_pipe) {
  for (k in out_arr) delete out_arr[k]
  for (k in out_piped) delete out_piped[k]
  n = length(s); in_sq = 0; in_ansic = 0; in_dq = 0; start = 1; seg_count = 0; prev_was_pipe = 0
  for (i = 1; i <= n; i++) {
    c = substr(s, i, 1)
    if (in_sq) {
      if (c == "\047") in_sq = 0
    } else if (in_ansic) {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "\047") in_ansic = 0
    } else if (in_dq) {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "\"") in_dq = 0
    } else {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\047") { in_ansic = 1; i++; continue }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\"") { in_dq = 1; i++; continue }
      if (c == "\047") { in_sq = 1; continue }
      if (c == "\"") { in_dq = 1; continue }
      c2 = substr(s, i, 2)
      if (c2 == "&&" || c2 == "||") {
        seg = substr(s, start, i - start)
        if (seg !~ /^[ \t]*$/) { seg_count++; out_arr[seg_count] = seg; out_piped[seg_count] = prev_was_pipe }
        prev_was_pipe = 0; i++; start = i + 1; continue
      }
      if (c2 == "|&") {
        seg = substr(s, start, i - start)
        if (seg !~ /^[ \t]*$/) { seg_count++; out_arr[seg_count] = seg; out_piped[seg_count] = 1 }
        prev_was_pipe = 1; i++; start = i + 1; continue
      }
      if (c == "|") {
        seg = substr(s, start, i - start)
        if (seg !~ /^[ \t]*$/) { seg_count++; out_arr[seg_count] = seg; out_piped[seg_count] = 1 }
        prev_was_pipe = 1; start = i + 1; continue
      }
      if (c == ";" || c == "&" || c == "(" || c == ")" || c == "{" || c == "}") {
        seg = substr(s, start, i - start)
        if (seg !~ /^[ \t]*$/) { seg_count++; out_arr[seg_count] = seg; out_piped[seg_count] = prev_was_pipe }
        prev_was_pipe = 0; start = i + 1; continue
      }
    }
  }
  if (start <= n) {
    seg = substr(s, start)
    if (seg !~ /^[ \t]*$/) { seg_count++; out_arr[seg_count] = seg; out_piped[seg_count] = prev_was_pipe }
  }
  return seg_count
}
function is_passive_test_cmdsubs(seg,    i, n, c, in_sq, in_ansic, in_dq, j, body_start, body, bt, in_sq2, in_ansic2, in_dq2, ch2, depth, closed, head) {
  n = length(seg); in_sq = 0; in_ansic = 0; in_dq = 0; bt = sprintf("%c", 96)
  for (i = 1; i <= n; i++) {
    c = substr(seg, i, 1)
    if (in_sq) {
      if (c == "\047") in_sq = 0
    } else if (in_ansic) {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "\047") in_ansic = 0
    } else {
      if (c == "\\" && i < n) { i++; continue }
      if (!in_dq && c == "$" && i < n && substr(seg, i + 1, 1) == "\047") { in_ansic = 1; i++; continue }
      if (!in_dq && c == "$" && i < n && substr(seg, i + 1, 1) == "\"") { in_dq = 1; i++; continue }
      if (!in_dq && c == "\047") { in_sq = 1; continue }
      if (c == "\"") { in_dq = (in_dq ? 0 : 1); continue }
      if (c == bt) return 0
      if (c == "$" && i < n && substr(seg, i + 1, 1) == "(") {
        body_start = i + 2; depth = 1; closed = 0
        in_sq2 = 0; in_ansic2 = 0; in_dq2 = 0
        for (j = body_start; j <= n; j++) {
          ch2 = substr(seg, j, 1)
          if (in_sq2) {
            if (ch2 == "\047") in_sq2 = 0
          } else if (in_ansic2) {
            if (ch2 == "\\" && j < n) { j++; continue }
            if (ch2 == "\047") in_ansic2 = 0
          } else if (in_dq2) {
            if (ch2 == "\\" && j < n) { j++; continue }
            if (ch2 == bt) return 0
            if (ch2 == "$" && j < n && substr(seg, j + 1, 1) == "(") return 0
            if (ch2 == "\"") in_dq2 = 0
          } else {
            if (ch2 == "\\" && j < n) { j++; continue }
            if (ch2 == "$" && j < n && substr(seg, j + 1, 1) == "\047") { in_ansic2 = 1; j++; continue }
            if (ch2 == "$" && j < n && substr(seg, j + 1, 1) == "\"") { in_dq2 = 1; j++; continue }
            if (ch2 == "\047") { in_sq2 = 1; continue }
            if (ch2 == "\"") { in_dq2 = 1; continue }
            if (ch2 == bt) return 0
            if (ch2 == "$" && j < n && substr(seg, j + 1, 1) == "(") return 0
            if (ch2 == ";" || ch2 == "|" || ch2 == "&" || ch2 == "<" || ch2 == ">") return 0
            if (ch2 == "(") { depth++; continue }
            if (ch2 == ")") {
              depth--
              if (depth == 0) { closed = 1; break }
            }
          }
        }
        if (!closed) return 0
        body = substr(seg, body_start, j - body_start)
        next_shell_token(body, 1)
        head = tok_val
        if (head !~ /^(grep|egrep|fgrep|rg|awk|sed|wc|stat|head|tail)$/) return 0
        i = j
      }
    }
  }
  return 1
}
function enqueue_unquoted_heredocs(s, is_shell,    i, n, c, in_sq, in_ansic, in_dq, arith, strip_tabs, q, dc, ec, delim, has_delim, bad_delim, added, d1, d2, d3, code, hcount) {
  n = length(s); in_sq = 0; in_ansic = 0; in_dq = 0; arith = 0; added = 0
  for (i = 1; i <= n; i++) {
    c = substr(s, i, 1)
    if (in_sq) {
      if (c == "\047") in_sq = 0
    } else if (in_ansic) {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "\047") in_ansic = 0
    } else if (in_dq) {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "\"") in_dq = 0
    } else {
      if (c == "\\" && i < n) { i++; continue }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\047") { in_ansic = 1; i++; continue }
      if (c == "$" && i < n && substr(s, i + 1, 1) == "\"") { in_dq = 1; i++; continue }
      if (c == "\047") { in_sq = 1; continue }
      if (c == "\"") { in_dq = 1; continue }
      if (substr(s, i, 2) == "((") { arith++; i++; continue }
      if (arith > 0 && substr(s, i, 2) == "))") { arith--; i++; continue }
      if (arith == 0 && substr(s, i, 2) == "<<") {
        if (substr(s, i, 3) == "<<<") { i += 2; continue }
        strip_tabs = (substr(s, i, 3) == "<<-" ? 1 : 0)
        i += (strip_tabs ? 3 : 2)
        while (i <= n && substr(s, i, 1) ~ /[ \t]/) i++
        q = ""; delim = ""; has_delim = 0; bad_delim = 0
        while (i <= n) {
          dc = substr(s, i, 1)
          if (q == "") {
            if (dc ~ /[ \t;&|<>()]/) break
            if (dc == "$" && i < n && substr(s, i + 1, 1) == "\047") { q = "$\047"; has_delim = 1; i += 2; continue }
            if (dc == "$" && i < n && substr(s, i + 1, 1) == "\"") { q = "\""; has_delim = 1; i += 2; continue }
            if (dc == "\047" || dc == "\"") { q = dc; has_delim = 1; i++; continue }
            if (dc == "\\" && i < n) { delim = delim substr(s, i + 1, 1); has_delim = 1; i += 2; continue }
            delim = delim dc; has_delim = 1; i++
          } else if (q == "\047") {
            if (dc == "\047") q = ""; else delim = delim dc
            i++
          } else if (q == "$\047") {
            if (dc == "\047") { q = ""; i++; continue }
            if (dc == "\\" && i < n) {
              ec = substr(s, i + 1, 1); i += 2
              if (ec == "\\" || ec == "\047" || ec == "\"" || ec == "?") {
                delim = delim ec
              } else if (ec == "a") {
                delim = delim sprintf("%c", 7)
              } else if (ec == "b") {
                delim = delim sprintf("%c", 8)
              } else if (ec == "e" || ec == "E") {
                delim = delim sprintf("%c", 27)
              } else if (ec == "f") {
                delim = delim sprintf("%c", 12)
              } else if (ec == "r") {
                delim = delim sprintf("%c", 13)
              } else if (ec == "t") {
                delim = delim sprintf("%c", 9)
              } else if (ec == "v") {
                delim = delim sprintf("%c", 11)
              } else if (ec == "n" || ec == "u" || ec == "U" || ec == "c") {
                bad_delim = 1
              } else if (ec == "x") {
                code = 0; hcount = 0
                if (i <= n) {
                  d1 = hex_digit_val(substr(s, i, 1))
                  if (d1 >= 0) { code = d1; hcount = 1; i++ }
                }
                if (hcount == 1 && i <= n) {
                  d2 = hex_digit_val(substr(s, i, 1))
                  if (d2 >= 0) { code = code * 16 + d2; hcount = 2; i++ }
                }
                if (hcount == 0) {
                  delim = delim "\\x"
                } else if (code == 0 || code == 10) {
                  bad_delim = 1
                } else {
                  delim = delim sprintf("%c", code)
                }
              } else {
                d1 = oct_digit_val(ec)
                if (d1 >= 0) {
                  code = d1
                  if (i <= n) {
                    d2 = oct_digit_val(substr(s, i, 1))
                    if (d2 >= 0) {
                      code = code * 8 + d2; i++
                      if (i <= n) {
                        d3 = oct_digit_val(substr(s, i, 1))
                        if (d3 >= 0) { code = code * 8 + d3; i++ }
                      }
                    }
                  }
                  code = code % 256
                  if (code == 0 || code == 10) {
                    bad_delim = 1
                  } else {
                    delim = delim sprintf("%c", code)
                  }
                } else {
                  delim = delim "\\" ec
                }
              }
              continue
            }
            delim = delim dc; i++
          } else {
            if (dc == "\\" && i < n) {
              ec = substr(s, i + 1, 1)
              if (ec == "\"" || ec == "\\" || ec == "$" || ec == "`") {
                delim = delim ec; i += 2; continue
              }
            }
            if (dc == "\"") q = ""; else delim = delim dc
            i++
          }
        }
        if (q != "" || bad_delim || !has_delim) {
          heredoc_err++
        } else {
          hq_tail++
          hq_delim[hq_tail] = delim
          hq_strip_tabs[hq_tail] = strip_tabs
          hq_is_shell[hq_tail] = is_shell
          added++
        }
        i--
      }
    }
  }
  return added
}
function heredoc_line_matches_front(shell_line,    candidate) {
  candidate = shell_line
  if (hq_strip_tabs[hq_head] == 1) {
    sub(/^\t+/, "", candidate)
  }
  return (candidate == hq_delim[hq_head]) ? 1 : 0
}
function next_shell_token(s, pos,    n, start, c, in_sq, in_ansic, in_dq, tok) {
  n = length(s)
  while (pos <= n && substr(s, pos, 1) ~ /[ \t]/) pos++
  if (pos > n) { tok_val = ""; tok_raw = ""; return pos }
  start = pos; in_sq = 0; in_ansic = 0; in_dq = 0; tok = ""
  while (pos <= n) {
    c = substr(s, pos, 1)
    if (in_sq) {
      if (c == "\047") { in_sq = 0; pos++; continue }
      tok = tok c; pos++
    } else if (in_ansic) {
      if (c == "\\" && pos < n) { tok = tok substr(s, pos + 1, 1); pos += 2; continue }
      if (c == "\047") { in_ansic = 0; pos++; continue }
      tok = tok c; pos++
    } else if (in_dq) {
      if (c == "\\" && pos < n) { tok = tok substr(s, pos + 1, 1); pos += 2; continue }
      if (c == "\"") { in_dq = 0; pos++; continue }
      tok = tok c; pos++
    } else {
      if (c ~ /[ \t<>]/) break
      if (c == "\\" && pos < n) { tok = tok substr(s, pos + 1, 1); pos += 2; continue }
      if (c == "$" && pos < n && substr(s, pos + 1, 1) == "\047") { in_ansic = 1; pos += 2; continue }
      if (c == "$" && pos < n && substr(s, pos + 1, 1) == "\"") { in_dq = 1; pos += 2; continue }
      if (c == "\047") { in_sq = 1; pos++; continue }
      if (c == "\"") { in_dq = 1; pos++; continue }
      tok = tok c; pos++
    }
  }
  tok_val = tok
  tok_raw = substr(s, start, pos - start)
  return pos
}
function escape_ere(s,    i, n, ch, out) {
  n = length(s); out = ""
  for (i = 1; i <= n; i++) {
    ch = substr(s, i, 1)
    if (index(".+^$()[]{}|*?", ch) > 0 || ch == "\\") {
      out = out "\\" ch
    } else {
      out = out ch
    }
  }
  return out
}
function path_basename(p,    idx) {
  idx = length(p)
  while (idx > 0 && substr(p, idx, 1) != "/") idx--
  return substr(p, idx + 1)
}
function normalize_script_token(tok,    is_abs, n_parts, parts, i, p, depth, out_parts, res) {
  if (index(tok, "$GITHUB_WORKSPACE/") == 1) tok = substr(tok, length("$GITHUB_WORKSPACE/") + 1)
  else if (index(tok, "${GITHUB_WORKSPACE}/") == 1) tok = substr(tok, length("${GITHUB_WORKSPACE}/") + 1)
  else if (index(tok, "$PWD/") == 1) tok = substr(tok, length("$PWD/") + 1)
  else if (index(tok, "${PWD}/") == 1) tok = substr(tok, length("${PWD}/") + 1)
  is_abs = (substr(tok, 1, 1) == "/" ? 1 : 0)
  gsub(/\/+/, "/", tok)
  n_parts = split(tok, parts, "/")
  depth = 0
  for (i = 1; i <= n_parts; i++) {
    p = parts[i]
    if (p == "" || p == ".") continue
    if (p == "..") {
      if (depth > 0 && out_parts[depth] != "..") {
        depth--
      } else if (!is_abs) {
        depth++; out_parts[depth] = ".."
      }
      continue
    }
    depth++; out_parts[depth] = p
  }
  res = (is_abs ? "/" : "")
  for (i = 1; i <= depth; i++) {
    res = res (i == 1 ? "" : "/") out_parts[i]
  }
  return (res == "" ? (is_abs ? "/" : ".") : res)
}
AWK

# Strips comment lines and unquoted heredoc bodies from shell scripts so passive
# comments or generated files cannot spoof consumer checks. Fails closed (exit 2)
# on any unclosed or unrecognized heredoc delimiter.
gpp_strip_shell_comments_and_heredocs() {
  local file="$1"
  awk "$GPP_AWK_SHELL_LEXER"'
    BEGIN { heredoc_reset(); heredoc_err = 0; pending_line = "" }
    hq_head <= hq_tail {
      if (heredoc_line_matches_front($0)) hq_head++
      next
    }
    {
      if (pending_line == "" && ($0 ~ /^[ \t]*#/ || $0 ~ /^[ \t]*$/)) next
      if (pending_line != "" && $0 ~ /^[ \t]*$/) {
        line_clean = strip_shell_comment(pending_line)
        pending_line = ""
        if (line_clean !~ /^[ \t]*$/) {
          print line_clean
          enqueue_unquoted_heredocs(line_clean, 0)
        }
        next
      }
      full_line = (pending_line == "" ? $0 : pending_line $0)
      if (ends_with_unquoted_backslash(full_line)) {
        pending_line = substr(full_line, 1, length(full_line) - 1)
        next
      }
      pending_line = ""
      line_clean = strip_shell_comment(full_line)
      if (line_clean !~ /^[ \t]*$/) {
        print line_clean
        enqueue_unquoted_heredocs(line_clean, 0)
      }
    }
    END {
      if (pending_line != "") {
        line_clean = strip_shell_comment(pending_line)
        if (line_clean !~ /^[ \t]*$/) {
          print line_clean
          enqueue_unquoted_heredocs(line_clean, 0)
        }
      }
      if (hq_head <= hq_tail || heredoc_err > 0) {
        print "Unclosed or unrecognized heredoc delimiter in " FILENAME > "/dev/stderr"
        exit 2
      }
    }
  ' "$file"
}

# Private storage is an approved source, but only through the one shared action:
# it admits by recorded identity and keeps the credential out of every consumer.
gpp_require_shared_staging() {
  local root="$1" rel="$2" expected="$3" file="$1/$2" count
  if grep -Eq '^jobs:[[:space:]]*$' "$file"; then
    count="$(gpp_audit_workflow_jobs "$file" | awk -F'\t' '{ s += $3 } END { print s + 0 }')"
  else
    count="$(grep -Ec '^[[:space:]]*(-[[:space:]]+)?uses:[[:space:]]*\./\.github/actions/stage-host-packages([[:space:]]+#.*|[[:space:]]*)$' "$file" || true)"
  fi
  if [[ "$expected" == 'at-least-1' ]]; then
    (( count >= 1 )) || { echo "$rel must stage host packages through the shared action at least once, found $count." >&2; return 1; }
  else
    [[ "$count" == "$expected" ]] || { echo "$rel must stage host packages through the shared action $expected time(s), found $count." >&2; return 1; }
  fi
  if grep -Eq 'drive\.google\.com|drive\.usercontent\.google\.com|googleapis\.com/drive' "$file"; then
    echo "$rel downloads from Google Drive outside the shared action." >&2
    return 1
  fi
}

gpp_extract_workflow_pr_paths() {
  local file="$1"
  awk '
    /^on:/ { in_on=1; next }
    in_on && /^[^ #]/ { in_on=0; in_pr=0; in_paths=0 }
    in_on && /^  pull_request:/ { in_pr=1; in_paths=0; next }
    in_pr && /^  [^ #]/ { in_pr=0; in_paths=0 }
    in_pr && /^    paths:/ { in_paths=1; next }
    in_paths && /^    [^ #-]/ { in_paths=0 }
    in_paths && /^[[:space:]]*#/ { next }
    in_paths && /^[[:space:]]*$/ { next }
    in_paths && /^      - / {
      line = $0
      sub(/^      - [\047"]?/, "", line)
      sub(/[\047"]?[[:space:]]*$/, "", line)
      if (length(line) > 0) print line
    }
  ' "$file"
}

gpp_glob_matches_path() {
  local pattern="$1" target="$2" regex="" i=0 len="${#pattern}" ch next
  while (( i < len )); do
    ch="${pattern:i:1}"
    next="${pattern:i+1:1}"
    if [[ "$ch" == '*' && "$next" == '*' ]]; then
      regex+=".*"
      (( i += 2 ))
      continue
    elif [[ "$ch" == '*' ]]; then
      regex+="[^/]*"
    elif [[ "$ch" == '?' ]]; then
      regex+="[^/]"
    else
      case "$ch" in
        '.'|'+'|'^'|'$'|'('|')'|'['|']'|'{'|'}'|'|'|'\')
          regex+="\\$ch" ;;
        *)
          regex+="$ch" ;;
      esac
    fi
    (( i += 1 ))
  done
  [[ "$target" =~ ^${regex}$ ]]
}

gpp_require_workflow_pr_trigger_coverage() {
  local root="$1" rel="$2" file="$1/$2"
  shift 2
  local -a required_targets=("$@")
  local -a pr_patterns=()
  local line target pattern matched

  while IFS= read -r line; do
    [[ -z "$line" ]] || pr_patterns+=("$line")
  done < <(gpp_extract_workflow_pr_paths "$file")

  if (( ${#pr_patterns[@]} == 0 )); then
    # Workflows with bare `pull_request:` (no path filter) trigger on every PR.
    if awk '
      /^on:/ { in_on=1; next }
      in_on && /^[^ #]/ { in_on=0 }
      in_on && /^  pull_request:[[:space:]]*$/ { found=1 }
      END { exit(found ? 0 : 1) }
    ' "$file"; then
      return 0
    fi
    echo "$rel consumes shared host staging on pull_request without pull_request.paths coverage." >&2
    return 1
  fi

  for target in "${required_targets[@]}"; do
    matched=0
    for pattern in "${pr_patterns[@]}"; do
      if gpp_glob_matches_path "$pattern" "$target"; then
        matched=1
        break
      fi
    done
    if (( matched == 0 )); then
      echo "$rel pull_request.paths does not cover shared host-staging dependency: $target" >&2
      return 1
    fi
  done
}

# Audits every job inside a workflow's jobs: section (YAML 1.2 block-scalar
# indentation and exact Bash multi-heredoc FIFO aware) so shared host-package
# staging, unconditional execution, installer calls, wizard completion, indirect
# script invocations, and spoofed run/heredoc directives are proven structurally
# within the same job.
gpp_audit_workflow_jobs() {
  local file="$1"
  local scripts_csv="${2:-}"
  awk -v scripts_csv="$scripts_csv" "$GPP_AWK_SHELL_LEXER"'
    function record_indirect_match(s) {
      step_has_consumer = 1
      indirect_count++
      if (first_indirect == 0) first_indirect = NR
      if (!(s in seen_indirect)) {
        seen_indirect[s] = 1
        indirect_list = (indirect_list == "" ? s : indirect_list "," s)
      }
    }
    function audit_indirect_segment(seg, seg_is_piped,    has_ref, i, s, pos, next_pos, t, raw, env_opaque, interp_opaque, is_syntax, is_c_mode, norm_t, next_tok, head_pos, head_tok, head_raw, bt) {
      has_ref = 0
      for (i = 1; i <= n_scripts; i++) {
        s = scripts_arr[i]
        if (s != "" && (index(seg, s) > 0 || (script_bn_regex[i] != "" && seg ~ script_bn_regex[i]))) {
          has_ref = 1; break
        }
      }
      if (!has_ref) return

      # State 2: Recognize direct (and safe non-split env / standard interpreter) invocations
      pos = 1; env_opaque = 0; interp_opaque = 0; is_syntax = 0; is_c_mode = 0
      while (1) {
        next_pos = next_shell_token(seg, pos)
        t = tok_val; raw = tok_raw
        if (t == "") break
        if (t == "if" || t == "then" || t == "elif" || t == "else" || t == "do" || t == "time" || t == "!" || t == "exec" || t == "command") {
          pos = next_pos; continue
        }
        if (raw ~ /^[A-Za-z_][A-Za-z0-9_]*=/) {
          pos = next_pos; continue
        }
        if (t ~ /^((\/usr)?\/bin\/)?env$/) {
          pos = next_pos
          while (1) {
            next_pos = next_shell_token(seg, pos)
            t = tok_val; raw = tok_raw
            if (t == "") { env_opaque = 1; break }
            if (t == "--") { pos = next_pos; break }
            if (t == "-u" || t == "-C" || t == "--unset" || t == "--chdir") {
              pos = next_pos
              pos = next_shell_token(seg, pos)
              continue
            }
            if (t ~ /^--unset=/ || t ~ /^--chdir=/ || t == "--ignore-environment" || t == "--null" || t == "--debug" || t ~ /^-[i0v]+$/) {
              pos = next_pos; continue
            }
            if (t ~ /^-/) {
              # Never skip env -S / --split-string / combined / unknown env flags
              env_opaque = 1; break
            }
            if (raw ~ /^[A-Za-z_][A-Za-z0-9_]*=/) { pos = next_pos; continue }
            break
          }
          if (env_opaque) break
          continue
        }
        break
      }

      if (!env_opaque && t != "") {
        if (t ~ /^((\/usr)?\/bin\/)?(bash|sh|dash|zsh|ksh)$/ || t == "source" || t == ".") {
          pos = next_pos
          if (t != "source" && t != ".") {
            while (1) {
              next_pos = next_shell_token(seg, pos)
              t = tok_val; raw = tok_raw
              if (t == "") { interp_opaque = 1; break }
              if (t == "--") { pos = next_pos; break }
              if (t == "--noexec") { is_syntax = 1; pos = next_pos; continue }
              if (t ~ /^--/) { interp_opaque = 1; break }
              if (t ~ /^[-+][A-Za-z0-9]+$/) {
                pos = next_pos
                if (index(t, "-") == 1 && index(t, "n") > 1) is_syntax = 1
                if (index(t, "-") == 1 && index(t, "c") > 1) is_c_mode = 1
                if (substr(t, length(t), 1) == "o" || substr(t, length(t), 1) == "O") {
                  pos = next_shell_token(seg, pos)
                  next_tok = tok_val
                  if (substr(t, 1, 1) == "-" && substr(t, length(t), 1) == "o" && next_tok == "noexec") {
                    is_syntax = 1
                  }
                }
                continue
              }
              break
            }
          }
          if (!interp_opaque && !is_c_mode && !is_syntax) {
            next_pos = next_shell_token(seg, pos)
            t = tok_val
            if (t != "") {
              norm_t = normalize_script_token(t)
              for (i = 1; i <= n_scripts; i++) {
                s = scripts_arr[i]
                if (s != "" && norm_t == s) {
                  record_indirect_match(s)
                  return
                }
              }
            }
          }
        } else {
          norm_t = normalize_script_token(t)
          for (i = 1; i <= n_scripts; i++) {
            s = scripts_arr[i]
            if (s != "" && norm_t == s) {
              record_indirect_match(s)
              return
            }
          }
        }
      }

      # State 1: Exempt only provably passive, unpiped, non-executing inspection references
      bt = sprintf("%c", 96)
      if (seg_is_piped == 0 && index(seg, bt) == 0) {
        if (is_syntax && !is_c_mode && !env_opaque && !interp_opaque && index(seg, "$(") == 0) {
          return
        }
        head_pos = 1
        while (1) {
          next_pos = next_shell_token(seg, head_pos)
          head_tok = tok_val; head_raw = tok_raw
          if (head_tok == "") break
          if (head_tok == "if" || head_tok == "then" || head_tok == "elif" || head_tok == "else" || head_tok == "do" || head_tok == "!") {
            head_pos = next_pos; continue
          }
          if (head_raw ~ /^[A-Za-z_][A-Za-z0-9_]*=/) {
            head_pos = next_pos; continue
          }
          break
        }
        if (index(seg, "$(") == 0 &&
            head_tok ~ /^(grep|egrep|fgrep|rg|awk|sed|diff|cmp|head|tail|wc|stat|ls|file|sha256sum|echo|printf|chmod|cp|mv|rm|mkdir|touch|git|cat|test|\[|\[\[)$/) {
          return
        }
        if ((head_tok == "test" || head_tok == "[" || head_tok == "[[") && is_passive_test_cmdsubs(seg)) {
          return
        }
      }

      # State 3: Fail closed on any opaque, piped, wrapped, env -S, eval, cmdsub, or variable-indirected reference
      opaque_indirect_count++
    }
    function audit_shell_command_line(raw_shell_line, is_single_line_run,    line_clean, line_pkgs, n_toks, toks, pkg_arg, n_segs, segs, seg_piped, k, seg, is_shell_cmd) {
      if (raw_shell_line ~ /^[ \t]*#/ || raw_shell_line ~ /^[ \t]*$/) return
      line_clean = strip_shell_comment(raw_shell_line)
      if ((in_run_block || is_single_line_run) &&
          line_clean ~ /uses:[[:space:]]*\.\/\.github\/actions\/stage-host-packages/) {
        spoof_count++
      }
      if (line_clean ~ /(^|[[:space:]"\047;|&(])release_install_selected_host_packages([[:space:]"\047;|&)]|$)/) {
        step_has_consumer = 1
        install_count++
        if (first_install == 0) first_install = NR
        line_pkgs = line_clean
        sub(/.*release_install_selected_host_packages[[:space:]]+/, "", line_pkgs)
        sub(/[[:space:]]*$/, "", line_pkgs)
        n_toks = split(line_pkgs, toks, /[[:space:]]+/)
        if (n_toks >= 4) {
          pkg_arg = toks[4]
          gsub(/[\047"]/, "", pkg_arg)
          installed_pkgs = (installed_pkgs == "" ? pkg_arg : installed_pkgs ";" pkg_arg)
        }
      }
      if (line_clean ~ /(^|[[:space:]"\047;|&(])release_install_selected_host_baseline([[:space:]"\047;|&)]|$)/) {
        step_has_consumer = 1
        baseline_install_count++
        install_count++
        if (first_install == 0) first_install = NR
      }
      if (line_clean ~ /eval-file[[:space:]]+[^#]*complete-host-installation\.php/) {
        step_has_consumer = 1
        wizard_count++
        if (first_wizard == 0) first_wizard = NR
      }
      n_segs = split_shell_segments(line_clean, segs, seg_piped)
      for (k = 1; k <= n_segs; k++) {
        seg = segs[k]
        if (is_single_line_run && k == 1) {
          sub(/^[ \t]*(-[ \t]+)?run:[ \t]*/, "", seg)
        }
        audit_indirect_segment(seg, seg_piped[k])
      }
      is_shell_cmd = (line_clean ~ /(^|[ \t;|&(])(((\/usr)?\/bin\/)?env[ \t]+)?((\/usr)?\/bin\/)?(bash|sh|dash|zsh|ksh|eval|exec|source|\.)([ \t]|[<>|;&)]|$)/ ? 1 : 0)
      enqueue_unquoted_heredocs(line_clean, is_shell_cmd)
    }
    function finish_run_block() {
      if (pending_line != "") {
        audit_shell_command_line(pending_line, 0)
        pending_line = ""
      }
      if (hq_head <= hq_tail || heredoc_err > 0) {
        unclosed_heredoc_count += (hq_head <= hq_tail ? (hq_tail - hq_head + 1) : 0) + heredoc_err
        heredoc_err = 0
      }
      in_run_block = 0; run_block_indent = 0
      heredoc_reset()
    }
    function flush_step() {
      finish_run_block()
      if (in_step && step_has_if && (step_has_stage || step_has_consumer)) {
        conditional_consumer_count++
      }
      in_step = 0
      step_has_if = 0; step_has_stage = 0; step_has_consumer = 0; in_stage_with = 0
    }
    function flush_job() {
      flush_step()
      if (job != "") {
        printf "%s\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%s\t%s\t%s\t%d\t%d\t%d\n",
          job, pr_reachable, stage_count, first_stage, conditional_consumer_count,
          install_count, first_install, baseline_install_count,
          wizard_count, first_wizard, indirect_count, first_indirect,
          (indirect_list == "" ? "-" : indirect_list),
          (staged_pkgs == "" ? "-" : staged_pkgs),
          (installed_pkgs == "" ? "-" : installed_pkgs),
          spoof_count, unclosed_heredoc_count, opaque_indirect_count
      }
      job = ""
    }
    BEGIN {
      n_scripts = split(scripts_csv, scripts_arr, ",")
      for (i = 1; i <= n_scripts; i++) {
        bn = path_basename(scripts_arr[i])
        script_bn_regex[i] = (bn != "" ? "(^|[^A-Za-z0-9_.-])" escape_ere(bn) "([^A-Za-z0-9_.-]|$)" : "")
      }
      heredoc_reset()
      heredoc_err = 0
      pending_line = ""
      unclosed_heredoc_count = 0
      opaque_indirect_count = 0
    }
    in_run_block {
      if ($0 ~ /^ *$/) {
        if (hq_head <= hq_tail && hq_delim[hq_head] == "") {
          hq_head++
        } else if (hq_head > hq_tail && pending_line != "") {
          audit_shell_command_line(pending_line, 0)
          pending_line = ""
        }
        next
      }
      match($0, /^ */)
      lead_spaces = RLENGTH
      if (run_block_indent == 0) {
        if (lead_spaces <= 8) {
          finish_run_block()
        } else {
          run_block_indent = lead_spaces
        }
      } else if (lead_spaces < run_block_indent) {
        finish_run_block()
      }
      if (in_run_block) {
        shell_line = substr($0, run_block_indent + 1)
        if (hq_head <= hq_tail) {
          if (heredoc_line_matches_front(shell_line)) {
            hq_head++
            next
          }
          if (shell_line ~ /uses:[[:space:]]*\.\/\.github\/actions\/stage-host-packages|release_install_selected_host_(packages|baseline)|complete-host-installation\.php/) {
            spoof_count++
          }
          if (hq_is_shell[hq_head]) {
            for (i = 1; i <= n_scripts; i++) {
              if (scripts_arr[i] != "" &&
                  (index(shell_line, scripts_arr[i]) > 0 ||
                   (script_bn_regex[i] != "" && shell_line ~ script_bn_regex[i]))) {
                spoof_count++
              }
            }
          }
          next
        }
        if (pending_line == "" && (shell_line ~ /^[ \t]*#/ || shell_line ~ /^[ \t]*$/)) next
        full_line = (pending_line == "" ? shell_line : pending_line shell_line)
        if (ends_with_unquoted_backslash(full_line)) {
          pending_line = substr(full_line, 1, length(full_line) - 1)
          next
        }
        pending_line = ""
        audit_shell_command_line(full_line, 0)
        next
      }
    }
    /^jobs:[[:space:]]*$/ { in_jobs = 1; next }
    in_jobs && /^[^ #]/ { flush_job(); in_jobs = 0; next }
    !in_jobs { next }
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    /^  [A-Za-z0-9_-]+:[[:space:]]*$/ {
      flush_job()
      job = $0
      sub(/^  /, "", job)
      sub(/:[[:space:]]*$/, "", job)
      pr_reachable = 1
      in_steps = 0; in_step = 0; in_run_block = 0; run_block_indent = 0
      step_has_if = 0; step_has_stage = 0; step_has_consumer = 0; in_stage_with = 0
      stage_count = 0; first_stage = 0; conditional_consumer_count = 0
      install_count = 0; first_install = 0; baseline_install_count = 0
      wizard_count = 0; first_wizard = 0
      indirect_count = 0; first_indirect = 0; indirect_list = ""
      staged_pkgs = ""; installed_pkgs = ""; spoof_count = 0
      unclosed_heredoc_count = 0; opaque_indirect_count = 0; heredoc_err = 0; pending_line = ""
      delete seen_indirect
      heredoc_reset()
      next
    }
    job == "" { next }
    !in_steps && /^    if:/ {
      expr = $0
      sub(/^    if:[[:space:]]*/, "", expr)
      if (expr ~ /^(\$\{\{[[:space:]]*)?github\.event_name[[:space:]]*==[[:space:]]*[\047"]pull_request[\047"]([[:space:]]*\}\})?([[:space:]]*\|\|[[:space:]].*)?[[:space:]]*$/) {
        pr_reachable = 1
      } else {
        pr_reachable = 0
      }
      next
    }
    /^    steps:[[:space:]]*$/ {
      in_steps = 1; in_step = 0; in_run_block = 0; run_block_indent = 0
      step_has_if = 0; step_has_stage = 0; step_has_consumer = 0; in_stage_with = 0
      heredoc_reset()
      next
    }
    in_steps && /^    [A-Za-z0-9_-]+:/ {
      flush_step()
      in_steps = 0
      next
    }
    in_steps && /^      - / {
      flush_step()
      in_step = 1
    }
    in_step && /^      (- |[[:space:]]{2})if:/ {
      step_has_if = 1
    }
    in_step && /^        [^ ]/ && !/^        with:[[:space:]]*$/ {
      in_stage_with = 0
    }
    in_step && /^      (- |[[:space:]]{2})uses:[[:space:]]*\.\/\.github\/actions\/stage-host-packages([[:space:]]+#.*|[[:space:]]*)$/ {
      step_has_stage = 1
      stage_count++
      if (first_stage == 0) first_stage = NR
      if (staged_pkgs == "") staged_pkgs = "gravityforms,gravityflow"
    }
    in_step && step_has_stage && /^        with:[[:space:]]*$/ {
      in_stage_with = 1
      next
    }
    in_step && in_stage_with && /^          packages:[[:space:]]*/ {
      val = $0
      sub(/^          packages:[[:space:]]*[\047"]?/, "", val)
      sub(/[\047"]?[[:space:]]*$/, "", val)
      staged_pkgs = val
    }
    in_step && /^      (- |[[:space:]]{2})run:[[:space:]]*[|>]([1-9][-+]?|[-+][1-9]?|)[[:space:]]*(#.*)?$/ {
      in_run_block = 1
      run_spec = $0
      sub(/^      (- |[[:space:]]{2})run:[[:space:]]*[|>]/, "", run_spec)
      sub(/[[:space:]]*(#.*)?$/, "", run_spec)
      if (match(run_spec, /[1-9]/)) {
        run_block_indent = 8 + substr(run_spec, RSTART, 1)
      } else {
        run_block_indent = 0
      }
      next
    }
    in_step && /^      (- |[[:space:]]{2})run:[[:space:]]*/ {
      audit_shell_command_line($0, 1)
    }
    END { flush_job() }
  ' "$file"
}

gpp_validate_workflow_job_staging() {
  local root="$1" rel="$2" file="$1/$2"
  shift 2
  local scripts_csv="" s
  for s in "$@"; do
    if [[ -z "$scripts_csv" ]]; then scripts_csv="$s"; else scripts_csv="${scripts_csv},${s}"; fi
  done

  local is_baseline_consumer=0 b
  for b in "${GPP_BASELINE_INSTALLER_CONSUMERS[@]}"; do
    if [[ "$b" == "$rel" ]]; then is_baseline_consumer=1; break; fi
  done
  local expected_direct_pkgs='gravityforms,gravityflow'
  if [[ "$rel" == '.github/workflows/srwf-registration-runtime.yml' ]]; then
    expected_direct_pkgs='gravityforms'
  fi

  local pr_direct_jobs=0 non_pr_direct_jobs=0 pr_indirect_jobs=0
  local -a pr_indirect_scripts=()
  local job_id pr_reachable stage_count first_stage conditional_consumer_count
  local install_count first_install baseline_install_count wizard_count first_wizard
  local indirect_count first_indirect indirect_list staged_pkgs installed_pkgs spoof_count unclosed_heredoc_count opaque_indirect_count
  local -a parsed_scripts=()
  local already seen_s

  while IFS=$'\t' read -r \
    job_id pr_reachable stage_count first_stage conditional_consumer_count \
    install_count first_install baseline_install_count \
    wizard_count first_wizard indirect_count first_indirect indirect_list \
    staged_pkgs installed_pkgs spoof_count unclosed_heredoc_count opaque_indirect_count; do
    [[ -z "$job_id" ]] && continue

    if (( unclosed_heredoc_count > 0 )); then
      echo "$rel job '$job_id' contains an unclosed or unrecognized heredoc delimiter." >&2
      return 1
    fi
    if (( opaque_indirect_count > 0 )); then
      echo "$rel job '$job_id' references a host-package consumer script through an opaque, piped, or wrapped shell invocation." >&2
      return 1
    fi
    if (( spoof_count > 0 )); then
      echo "$rel job '$job_id' embeds host-package staging or installer directives inside a shell run block or heredoc." >&2
      return 1
    fi
    if (( conditional_consumer_count > 0 )); then
      echo "$rel job '$job_id' puts a step-level if: condition on a host-package staging or consumer step." >&2
      return 1
    fi
    if (( baseline_install_count > 0 )); then
      echo "$rel job '$job_id' still invokes release_install_selected_host_baseline." >&2
      return 1
    fi

    if (( install_count > 0 || wizard_count > 0 )); then
      if (( install_count < 1 || wizard_count < 1 )); then
        echo "$rel job '$job_id' must invoke both release_install_selected_host_packages and complete-host-installation.php in the same job." >&2
        return 1
      fi
      if (( stage_count != 1 )); then
        echo "$rel job '$job_id' consumes host packages without exactly one ./.github/actions/stage-host-packages step in the same job (found $stage_count)." >&2
        return 1
      fi
      if (( !(first_stage < first_install && first_install < first_wizard) )); then
        echo "$rel job '$job_id' must run stage-host-packages (L$first_stage) before installer (L$first_install) and wizard completion (L$first_wizard)." >&2
        return 1
      fi
      if (( is_baseline_consumer == 1 )); then
        if [[ "$staged_pkgs" != "$expected_direct_pkgs" || "$installed_pkgs" != "$expected_direct_pkgs" ]]; then
          echo "$rel job '$job_id' package-ID parity mismatch (staged='$staged_pkgs', installed='$installed_pkgs', expected='$expected_direct_pkgs')." >&2
          return 1
        fi
      else
        if [[ "$installed_pkgs" != 'gravityforms' && "$installed_pkgs" != 'gravityforms,gravityflow' ]]; then
          echo "$rel job '$job_id' passes invalid package set to installer: '$installed_pkgs'." >&2
          return 1
        fi
        if [[ "$staged_pkgs" != "$installed_pkgs" ]]; then
          echo "$rel job '$job_id' package-ID parity mismatch (staged='$staged_pkgs', installed='$installed_pkgs')." >&2
          return 1
        fi
      fi
      if (( pr_reachable == 1 )); then
        (( pr_direct_jobs += 1 ))
      else
        (( non_pr_direct_jobs += 1 ))
      fi
    elif (( indirect_count > 0 )); then
      if (( stage_count != 1 )); then
        echo "$rel job '$job_id' invokes indirect host-package consumer(s) ($indirect_list) without exactly one ./.github/actions/stage-host-packages step in the same job (found $stage_count)." >&2
        return 1
      fi
      if (( !(first_stage < first_indirect) )); then
        echo "$rel job '$job_id' must run stage-host-packages (L$first_stage) before indirect consumer ($indirect_list at L$first_indirect)." >&2
        return 1
      fi
      if [[ "$staged_pkgs" != 'gravityforms,gravityflow' ]]; then
        echo "$rel job '$job_id' indirect consumer requires staging 'gravityforms,gravityflow', found '$staged_pkgs'." >&2
        return 1
      fi
      if (( pr_reachable == 1 )); then
        (( pr_indirect_jobs += 1 ))
        IFS=',' read -r -a parsed_scripts <<< "$indirect_list"
        for s in "${parsed_scripts[@]}"; do
          [[ -z "$s" || "$s" == "-" ]] && continue
          already=0
          for seen_s in "${pr_indirect_scripts[@]:-}"; do
            if [[ "$seen_s" == "$s" ]]; then already=1; break; fi
          done
          if (( already == 0 )); then
            pr_indirect_scripts+=("$s")
          fi
        done
      fi
    elif (( stage_count > 0 )); then
      echo "$rel job '$job_id' stages host packages without consuming them in the same job." >&2
      return 1
    fi
  done < <(gpp_audit_workflow_jobs "$file" "$scripts_csv")

  if (( pr_direct_jobs + non_pr_direct_jobs > 0 )); then
    if (( pr_direct_jobs < 1 )); then
      echo "$rel gates all direct host-package consumer jobs behind non-PR if: conditions; at least one PR-reachable consumer job is required." >&2
      return 1
    fi
    gpp_require_workflow_pr_trigger_coverage "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" || return 1
  fi

  if (( pr_indirect_jobs > 0 )); then
    gpp_require_workflow_pr_trigger_coverage \
      "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" "${pr_indirect_scripts[@]}" || return 1
  fi
}

gpp_require_fixture_consumer() {
  local root="$1"
  local rel="$2"
  local mode="${3:-auto}"
  local file="$root/$rel"

  [[ -f "$file" ]] || { echo "Missing CI package consumer: $rel" >&2; return 1; }
  local ids='gravityforms,gravityflow'
  if [[ "$mode" == 'gf-only' ]] || [[ "$mode" == 'auto' && "$rel" == '.github/workflows/srwf-registration-runtime.yml' ]]; then
    ids='gravityforms'
  fi
  if [[ "$rel" == .github/workflows/* ]]; then
    gpp_audit_workflow_jobs "$file" | awk -F'\t' -v expected_ids="$ids" '
      {
        inst += $6; base += $8; wiz += $9; spoof += $16; unclosed += $17; opaque += $18
        if ($15 != "-" && $15 != expected_ids) bad_pkg = 1
      }
      END {
        exit((inst >= 1 && base == 0 && wiz >= 1 && spoof == 0 && unclosed == 0 && opaque == 0 && bad_pkg == 0) ? 0 : 1)
      }
    ' || {
      echo "$rel does not structurally consume its explicit shared selected host installer ($ids) and wizard completion." >&2
      return 1
    }
  else
    local active_shell
    active_shell="$(gpp_strip_shell_comments_and_heredocs "$file")"
    grep -Eq "release_install_selected_host_packages .* $ids[[:space:]]*$" <<< "$active_shell" || {
      echo "$rel does not consume its explicit shared selected host installer ($ids)." >&2
      return 1
    }
    grep -Fq 'tests/repro-evidence-lab/complete-host-installation.php' <<< "$active_shell" || {
      echo "$rel does not complete the host installation wizard." >&2
      return 1
    }
  fi
  if grep -Fq 'release_install_selected_host_baseline' "$file"; then
    echo "$rel still binds a fixed minimum-version baseline host installer." >&2
    return 1
  fi
  gpp_reject_package_network_fallback_file "$file"
  if grep -Eq 'gravityforms-3\.1\.1\.1-owner-supplied-source-package\.zip|gravityflow-3\.1\.0-owner-supplied-source-package\.zip' "$file"; then
    echo "$rel still binds an obsolete Gravity package filename." >&2
    return 1
  fi
  [[ "$rel" == scripts/* ]] || gpp_require_shared_staging "$root" "$rel" 1 || return 1
  if [[ "$rel" == .github/workflows/* ]]; then
    gpp_require_workflow_pr_trigger_coverage "$root" "$rel" "${GPP_SHARED_STAGING_DEPENDENCIES[@]}" || return 1
  fi
  if [[ "$rel" == '.github/workflows/blocksy-free-inbox-smoke.yml' ]]; then
    awk '!/^[[:space:]]*#/ && index($0, "name: blocksy-free-inbox-smoke-${{ github.run_id }}-${{ github.run_attempt }}") > 0 { found=1 } END { exit(found ? 0 : 1) }' "$file" || {
      echo "$rel does not scope its uploaded artifact name to run_id and run_attempt." >&2
      return 1
    }
  fi
}

gpp_discover_installer_consumers() {
  local root="$1" file rel active_shell
  if [[ -d "$root/.github/workflows" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      if gpp_audit_workflow_jobs "$file" | awk -F'\t' '($6 + $8 + $9) > 0 { found=1 } END { exit(found ? 0 : 1) }'; then
        printf '%s\n' "$rel"
      fi
    done < <(find "$root/.github/workflows" -maxdepth 1 -type f \( -name '*.yml' -o -name '*.yaml' \) | LC_ALL=C sort)
  fi
  if [[ -d "$root/scripts" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      case "$rel" in
        scripts/validate-ci-package-sources.sh|scripts/release/release-lib.sh|scripts/ci/stage-host-packages.mjs|scripts/ci/stage-host-packages.test.mjs)
          continue ;;
      esac
      if [[ "$rel" == *.sh ]]; then
        active_shell="$(gpp_strip_shell_comments_and_heredocs "$file")" || return 1
        if grep -Eq 'release_install_selected_host_(packages|baseline)|complete-host-installation\.php' <<< "$active_shell"; then
          printf '%s\n' "$rel"
        fi
      else
        if grep -Eq 'release_install_selected_host_(packages|baseline)|complete-host-installation\.php' "$file"; then
          printf '%s\n' "$rel"
        fi
      fi
    done < <(find "$root/scripts" -type f \( -name '*.sh' -o -name '*.php' -o -name '*.mjs' -o -name '*.js' \) | LC_ALL=C sort)
  fi
}

gpp_validate_ci_package_consumers_and_triggers() {
  local root="${1:-.}"
  local -a discovered_consumers=()
  local -a script_consumers=()
  local discovered_output line rel spec expected_count file

  discovered_output="$(gpp_discover_installer_consumers "$root")" || return 1
  while IFS= read -r line; do
    [[ -z "$line" ]] || discovered_consumers+=("$line")
  done <<< "$discovered_output"

  # Guard against silent removal of any established consumer.
  for rel in "${GPP_BASELINE_INSTALLER_CONSUMERS[@]}"; do
    local found=0
    for line in "${discovered_consumers[@]}"; do
      if [[ "$line" == "$rel" ]]; then found=1; break; fi
    done
    if (( found == 0 )); then
      echo "Expected CI host-package consumer is missing or no longer invokes shared host installation: $rel" >&2
      return 1
    fi
  done

  for rel in "${discovered_consumers[@]}"; do
    gpp_require_fixture_consumer "$root" "$rel" 'auto' || return 1
    if [[ "$rel" == scripts/* ]]; then
      script_consumers+=("$rel")
    fi
  done

  for spec in "${GPP_BASELINE_ACTION_WORKFLOWS[@]}"; do
    rel="${spec%%:*}"
    expected_count="${spec##*:}"
    [[ -f "$root/$rel" ]] || { echo "Missing baseline shared-staging workflow: $rel" >&2; return 1; }
    gpp_require_shared_staging "$root" "$rel" "$expected_count" || return 1
  done

  # Audit EVERY workflow file at job level (including direct and indirect
  # consumers and newly added workflows) to prove same-job staging co-location,
  # unconditional execution, step ordering, and PR trigger coverage.
  if [[ -d "$root/.github/workflows" ]]; then
    while IFS= read -r file; do
      rel="${file#"$root/"}"
      gpp_reject_package_network_fallback_file "$file" || return 1
      if grep -Eq 'drive\.google\.com|drive\.usercontent\.google\.com|googleapis\.com/drive' "$file"; then
        echo "$rel downloads from Google Drive outside the shared action." >&2
        return 1
      fi
      gpp_validate_workflow_job_staging "$root" "$rel" "${script_consumers[@]}" || return 1
    done < <(find "$root/.github/workflows" -maxdepth 1 -type f \( -name '*.yml' -o -name '*.yaml' \) | LC_ALL=C sort)
  fi

  GPP_DISCOVERED_CONSUMER_COUNT="${#discovered_consumers[@]}"
}

gpp_validate_ci_package_sources() {
  local root="${1:-.}"
  gpp_reject_known_invalid_package_sources "$root"
  gpp_validate_ci_package_consumers_and_triggers "$root"

  local shared="$root/scripts/release/release-lib.sh"
  for required in 'verify-wu21-package-fixtures.php' 'GPP_HOST_PACKAGE_ROOT' 'selected-runtime=' 'sha256sum -c -' "stat -c '%s'" 'release_select_host_baseline'; do
    grep -Fq -- "$required" "$shared" || { echo "Shared host installer missing $required." >&2; return 1; }
  done
  gpp_reject_package_network_fallback_file "$shared"

  local config="$root/tests/repro-evidence-lab/lab-config.json"
  [[ -f "$config" ]] || { echo "Missing WU21 lab config." >&2; return 1; }
  if grep -Eq 'drive_file_id|GOOGLE_DRIVE_PUBLIC_LINK|drive\.google\.com|drive\.usercontent\.google\.com' "$config"; then
    echo "WU21 lab config still declares Google Drive package authority." >&2
    return 1
  fi

  php "$root/tests/repro-evidence-lab/verify-wu21-package-fixtures.php" "$root/tests/fixtures/wu21-packages" --identity-only
  local qualification
  qualification="$(php -r '$m=json_decode(file_get_contents($argv[1]),true); echo empty($m["selected_packages"])?"INCOMPLETE_SELECTED_INPUTS_REQUIRED":"SELECTED_INPUTS_RECORDED_RUNTIME_NOT_PROVEN_HERE";' "$root/tests/fixtures/wu21-packages/manifest.json")"
  echo "CI_PACKAGE_SOURCE_POLICY_PASS consumers=${GPP_DISCOVERED_CONSUMER_COUNT} known_invalid_source_refs=0 direct_consumer_network_fallback=0 authority=tests/fixtures/wu21-packages/manifest.json host_qualification=$qualification"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  gpp_validate_ci_package_sources "${1:-.}"
fi
