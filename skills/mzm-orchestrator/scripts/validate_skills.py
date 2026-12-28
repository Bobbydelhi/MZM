#!/usr/bin/env python3
"""Validate all MZM SKILL.md files, strict YAML frontmatter safety, schemas, evals, and 12x3 structure."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path


EXPECTED_SUBSKILLS = [
    "mzm-01-maps-zone-discovery",
    "mzm-02-gbp-audit",
    "mzm-03-web-conversion-audit",
    "mzm-04-local-seo-audit",
    "mzm-05-reputation-reviews",
    "mzm-06-social-presence",
    "mzm-07-visual-content-audit",
    "mzm-08-paid-media-detection",
    "mzm-09-lead-funnel-followup",
    "mzm-10-ai-automation-opportunities",
    "mzm-11-zone-competitive-benchmark",
    "mzm-12-diagnosis-offer-scoring",
]

NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


def parse_frontmatter(text: str) -> tuple[dict[str, str], str, list[str]]:
    """Parse YAML frontmatter strictly enough to catch unquoted '#' comments, CRLF, and quotes."""
    normalized = text.replace("\r\n", "\n")
    match = re.match(r"^---\n(.*?)\n---\n(.*)$", normalized, re.DOTALL)
    if not match:
        raise ValueError("Missing or malformed YAML frontmatter")
    raw_yaml, body = match.group(1), match.group(2)
    meta: dict[str, str] = {}
    warnings: list[str] = []
    lines = raw_yaml.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip() or line.lstrip().startswith("#"):
            i += 1
            continue
        if ":" not in line:
            raise ValueError(f"Invalid frontmatter line: {line}")
        key, val = line.split(":", 1)
        key = key.strip()
        val = val.strip()
        if val in ("|", ">", "|-", ">-"):
            block: list[str] = []
            i += 1
            while i < len(lines) and (lines[i].startswith("  ") or not lines[i].strip()):
                block.append(lines[i].strip())
                i += 1
            meta[key] = " ".join(part for part in block if part)
            continue
        if (val.startswith('"') and val.endswith('"') and len(val) >= 2) or (
            val.startswith("'") and val.endswith("'") and len(val) >= 2
        ):
            meta[key] = val[1:-1]
        else:
            if " #" in val:
                raise ValueError(
                    f"Unquoted ' #' in frontmatter key '{key}' will be truncated as a YAML comment; wrap value in quotes."
                )
            meta[key] = val
        i += 1
    return meta, body, warnings


def validate_skill_md(skill_dir: Path, expected_name: str) -> list[str]:
    errors: list[str] = []
    skill_md = skill_dir / "SKILL.md"
    if not skill_md.exists():
        return [f"Missing {skill_md}"]
    text = skill_md.read_text(encoding="utf-8")
    lines = text.splitlines()
    if len(lines) >= 500:
        errors.append(f"{skill_md} exceeds 500-line guideline ({len(lines)} lines)")
    try:
        meta, body, _ = parse_frontmatter(text)
    except ValueError as exc:
        return [f"{skill_md}: {exc}"]
    name = meta.get("name", "")
    if name != expected_name:
        errors.append(f"{skill_md} frontmatter name '{name}' != '{expected_name}'")
    if not NAME_RE.match(name):
        errors.append(f"{skill_md} frontmatter name '{name}' violates kebab-case/length rules")
    desc = meta.get("description", "")
    if not desc or len(desc) < 40:
        errors.append(f"{skill_md} description is missing or too short")
    if len(desc) > 1024:
        errors.append(f"{skill_md} description exceeds 1024 chars ({len(desc)})")
    if "<" in desc or ">" in desc:
        errors.append(f"{skill_md} description should not contain '<' or '>'")
    compat = meta.get("compatibility", "")
    if len(compat) > 500:
        errors.append(f"{skill_md} compatibility exceeds 500 chars ({len(compat)})")
    if not body.strip():
        errors.append(f"{skill_md} body is empty")
    return errors


def validate_evals_file(eval_file: Path, expected_skill_name: str, min_evals: int) -> list[str]:
    errors: list[str] = []
    if not eval_file.exists():
        return [f"Missing {eval_file}"]
    try:
        edata = json.loads(eval_file.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return [f"Invalid JSON in {eval_file}: {exc}"]
    if not isinstance(edata, dict):
        return [f"{eval_file} root must be an object"]
    if edata.get("skill_name") != expected_skill_name:
        errors.append(f"{eval_file} skill_name '{edata.get('skill_name')}' != '{expected_skill_name}'")
    evals = edata.get("evals")
    if not isinstance(evals, list) or len(evals) < min_evals:
        errors.append(f"{eval_file} should include at least {min_evals} eval prompts")
        return errors
    for idx, item in enumerate(evals):
        if not isinstance(item, dict):
            errors.append(f"{eval_file} evals[{idx}] must be an object")
            continue
        for req in ("id", "prompt", "expected_output", "files"):
            if req not in item:
                errors.append(f"{eval_file} evals[{idx}] missing required field '{req}'")
        if "files" in item and not isinstance(item["files"], list):
            errors.append(f"{eval_file} evals[{idx}].files must be a list")
    return errors


def validate_repo(repo_root: Path, skills_dir: Path | None = None) -> list[str]:
    errors: list[str] = []
    skills_root = skills_dir or (repo_root / "skills")
    if not skills_root.exists():
        return [f"Missing skills directory: {skills_root}"]

    # Validate orchestrator
    orch_dir = skills_root / "mzm-orchestrator"
    errors.extend(validate_skill_md(orch_dir, "mzm-orchestrator"))
    for ref in ("architecture.md", "data-contracts.md", "service-catalog.md", "subagents-index.md"):
        if not (orch_dir / "references" / ref).exists():
            errors.append(f"Missing orchestrator reference: {ref}")
    if not (orch_dir / "assets" / "report-template.md").exists():
        errors.append("Missing orchestrator assets/report-template.md")
    errors.extend(validate_evals_file(orch_dir / "evals" / "evals.json", "mzm-orchestrator", 2))

    index_path = orch_dir / "references" / "subagents-index.md"
    index_text = index_path.read_text(encoding="utf-8") if index_path.exists() else ""

    # Validate 12 sub-skills and 36 sub-subagents
    total_units = 0
    for name in EXPECTED_SUBSKILLS:
        sdir = skills_root / name
        if not sdir.exists():
            errors.append(f"Missing sub-skill directory: {sdir}")
            continue
        errors.extend(validate_skill_md(sdir, name))

        prompts_md = sdir / "references" / "subagent-prompts.md"
        if not prompts_md.exists():
            errors.append(f"Missing {prompts_md}")
        else:
            ptext = prompts_md.read_text(encoding="utf-8")
            units = re.findall(r"^### Sub-subagent \d+\.\d+ — `([^`]+)`", ptext, re.MULTILINE)
            if len(units) != 3:
                errors.append(f"{prompts_md} must define exactly 3 named sub-subagents, found {len(units)}")
            for slug in units:
                if index_text and f"`{slug}`" not in index_text:
                    errors.append(f"Sub-subagent '{slug}' from {prompts_md} missing in subagents-index.md")
            coord_match = re.search(r"^## Coordinator Subagent: `([^`]+)`", ptext, re.MULTILINE)
            if not coord_match:
                errors.append(f"{prompts_md} missing Coordinator Subagent header")
            elif index_text and f"`{coord_match.group(1)}`" not in index_text:
                errors.append(f"Coordinator '{coord_match.group(1)}' missing in subagents-index.md")
            total_units += len(units)

        schema_file = sdir / "references" / "output-schema.json"
        if not schema_file.exists():
            errors.append(f"Missing {schema_file}")
        else:
            try:
                schema = json.loads(schema_file.read_text(encoding="utf-8"))
                if "$schema" not in schema and "type" not in schema:
                    errors.append(f"{schema_file} does not look like a JSON schema")
                mod_const = schema.get("properties", {}).get("module_id", {}).get("const")
                if mod_const != name:
                    errors.append(f"{schema_file} module_id const '{mod_const}' != '{name}'")
            except json.JSONDecodeError as exc:
                errors.append(f"Invalid JSON in {schema_file}: {exc}")

        errors.extend(validate_evals_file(sdir / "evals" / "evals.json", name, 2))

    if total_units != 36:
        errors.append(f"Expected 36 total sub-subagents across 12 sub-skills, found {total_units}")
    if skills_dir is None:
        errors.extend(validate_plugin_manifests(repo_root))
    return errors


SECRET_PATTERNS = [
    re.compile(r"\bAIza[0-9A-Za-z_-]{30,}\b"),
    re.compile(r"\bsk-[0-9A-Za-z_-]{20,}\b"),
    re.compile(r"\bghp_[0-9A-Za-z]{25,}\b"),
    re.compile(r"\bgithub_pat_[0-9A-Za-z_]{25,}\b"),
    re.compile(r"\bEAAG[0-9A-Za-z]{20,}\b"),
    re.compile(r"://[^/@\s\"']+:[^/@\s\"']+@"),
    re.compile(r"(?:api_key|access_token|password)\s*=\s*(?!REDACTED\b|\[)[^\s&\"']+", re.IGNORECASE),
]
LOCAL_PATH_PATTERNS = ["/home/", "/Users/", "/root/", "C:\\Users\\"]


def _scan_text_safety(path: Path, text: str) -> list[str]:
    errs: list[str] = []
    for lp in LOCAL_PATH_PATTERNS:
        if lp in text:
            errs.append(f"Local path leak ('{lp}') found in {path}")
    for pat in SECRET_PATTERNS:
        if pat.search(text):
            errs.append(f"Potential secret token found in {path}")
    return errs


PLUGIN_ROOT_PREFIX = "${CLAUDE_PLUGIN_ROOT}/"
PROJECT_ROOT_PREFIX = "${CLAUDE_PROJECT_DIR:-.}/"


def _validate_mcp_launcher(repo_root: Path, label: str, servers: object, prefix: str) -> list[str]:
    """Require an 'mzm' server whose launcher starts with the root variable that is set in that context."""
    server = servers.get("mzm") if isinstance(servers, dict) else None
    if not isinstance(server, dict):
        return [f"{label} missing mcpServers.mzm entry"]
    launchers = [a for a in server.get("args") or [] if isinstance(a, str) and a.startswith(prefix)]
    if not launchers:
        return [f"{label} mcpServers.mzm launcher must start with '{prefix}'"]
    return [
        f"{label} mcpServers.mzm launcher missing: {a[len(prefix):]}"
        for a in launchers
        if not (repo_root / a[len(prefix):]).exists()
    ]


def validate_plugin_manifests(repo_root: Path) -> list[str]:
    errors: list[str] = []
    plugin_servers: object = None
    pkg_path = repo_root / "package.json"
    plugin_path = repo_root / ".claude-plugin" / "plugin.json"
    market_path = repo_root / ".claude-plugin" / "marketplace.json"
    mcp_path = repo_root / ".mcp.json"
    if not pkg_path.exists():
        return errors

    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    pkg_version = pkg.get("version")
    pkg_keywords = set(pkg.get("keywords") or [])

    for entry in pkg.get("files") or []:
        if isinstance(entry, str) and not entry.startswith("!"):
            # dist/ is build output: absent in a fresh checkout and checked by tests/check-package.mjs
            if entry.split("/")[0] == "dist" and not (repo_root / "dist").exists():
                continue
            if not (repo_root / entry).exists():
                errors.append(f"package.json files[] entry does not exist: {entry}")

    if plugin_path.exists():
        ptext = plugin_path.read_text(encoding="utf-8")
        errors.extend(_scan_text_safety(plugin_path, ptext))
        plugin = json.loads(ptext)
        if plugin.get("version") != pkg_version:
            errors.append(f"plugin.json version '{plugin.get('version')}' != package.json '{pkg_version}'")
        if set(plugin.get("keywords") or []) != pkg_keywords:
            errors.append("plugin.json keywords do not match package.json keywords 1:1")
        for key in ("commands", "skills", "mcpServers"):
            ref = plugin.get(key)
            if isinstance(ref, str) and not (repo_root / ref).exists():
                errors.append(f"plugin.json '{key}' target does not exist: {ref}")
        plugin_servers = plugin.get("mcpServers")
        if isinstance(plugin_servers, str) and (repo_root / plugin_servers).exists():
            plugin_servers = json.loads((repo_root / plugin_servers).read_text(encoding="utf-8")).get("mcpServers")
        errors.extend(_validate_mcp_launcher(repo_root, "plugin.json", plugin_servers, PLUGIN_ROOT_PREFIX))
        cmd_dir = repo_root / "commands"
        if cmd_dir.exists():
            cmd_files = sorted(cmd_dir.glob("*.md"))
            if not cmd_files:
                errors.append("commands/ directory contains no .md slash commands")
            for cf in cmd_files:
                ctext = cf.read_text(encoding="utf-8")
                errors.extend(_scan_text_safety(cf, ctext))
                try:
                    cmeta, cbody, _ = parse_frontmatter(ctext)
                    if not cmeta.get("description"):
                        errors.append(f"Command {cf.name} missing frontmatter description")
                    if not cbody.strip():
                        errors.append(f"Command {cf.name} body is empty")
                except ValueError as exc:
                    errors.append(f"Command {cf.name}: {exc}")
    else:
        errors.append("Missing .claude-plugin/plugin.json")

    if market_path.exists():
        mtext = market_path.read_text(encoding="utf-8")
        errors.extend(_scan_text_safety(market_path, mtext))
        market = json.loads(mtext)
        plugins = market.get("plugins") or []
        if not plugins:
            errors.append("marketplace.json must list at least one plugin")
        for p in plugins:
            if p.get("version") != pkg_version:
                errors.append(f"marketplace.json plugin '{p.get('name')}' version '{p.get('version')}' != '{pkg_version}'")
            src = p.get("source")
            if isinstance(src, str) and not (repo_root / src).exists():
                errors.append(f"marketplace.json plugin source does not exist: {src}")
    else:
        errors.append("Missing .claude-plugin/marketplace.json")

    if mcp_path.exists():
        mcptext = mcp_path.read_text(encoding="utf-8")
        errors.extend(_scan_text_safety(mcp_path, mcptext))
        mcp = json.loads(mcptext)
        servers = mcp.get("mcpServers") or {}
        errors.extend(_validate_mcp_launcher(repo_root, ".mcp.json", servers, PROJECT_ROOT_PREFIX))
        # Claude Code also loads this file in plugin mode; only same-named plugin.json servers override it.
        for name in sorted(set(servers) - set(plugin_servers if isinstance(plugin_servers, dict) else {})):
            errors.append(f".mcp.json server '{name}' is not declared in plugin.json, so plugin installs would register it too")
    else:
        errors.append("Missing .mcp.json")

    examples_dir = repo_root / "examples"
    if examples_dir.exists():
        for ef in examples_dir.rglob("*"):
            if ef.is_file() and ef.suffix.lower() in (".md", ".json", ".csv", ".txt", ".html"):
                errors.extend(_scan_text_safety(ef, ef.read_text(encoding="utf-8")))

    readme_path = repo_root / "README.md"
    # Preview images are deliberately left out of the npm package, so check them only in a checkout.
    if readme_path.exists() and "node_modules" not in repo_root.parts:
        rtext = readme_path.read_text(encoding="utf-8")
        for img_ref in re.findall(r"!\[[^\]]*\]\(([^)]+)\)", rtext):
            if not re.match(r"^https?://", img_ref, flags=re.IGNORECASE):
                clean_ref = img_ref.split("#", 1)[0].split("?", 1)[0].strip()
                if clean_ref and not (repo_root / clean_ref).exists():
                    errors.append(f"README.md references missing local image: {clean_ref}")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate MZM SKILL.md files, plugin manifests, and 12x3 structure.")
    parser.add_argument("--repo-root", default=None, help="Repository root path")
    parser.add_argument("--skills-dir", default=None, help="Override skills directory path")
    args = parser.parse_args()

    repo_root = Path(args.repo_root).resolve() if args.repo_root else Path(__file__).resolve().parents[3]
    skills_dir = Path(args.skills_dir).resolve() if args.skills_dir else None
    errors = validate_repo(repo_root, skills_dir)
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1
    suffix = " + plugin/marketplace/MCP manifests" if skills_dir is None else ""
    print(
        f"OK: All 13 SKILL.md files (1 orchestrator + 12 sub-skills; 12 coordinators + 36 sub-subagents = 48 roles){suffix} passed validation."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
