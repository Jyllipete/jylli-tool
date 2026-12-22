'use strict'
// NVIDIA driver settings through NVAPI's profile store (DRS), the same store NVIDIA Control Panel edits. Function ids, setting ids, values and
// struct layouts come from NVIDIA's public MIT-licensed headers (github.com/NVIDIA/nvapi: nvapi_interface.h, NvApiDriverSettings.h, nvapi.h).
// Every run reads back in a NEW session, so the answer is what the driver stored, not what was asked. Pure script + parser; deps.runPS runs it.
//   SETTINGS        the only settings this app may read or write, with the only values it may write
//   service.read    what is set, globally or for a program
//   service.apply   write, save, read back
//   undoHandler     journal kind 'nvidia-drs': put the old value back, or remove the setting if there was none

const MARK = 'JJNV:'
const KIND = 'nvidia-drs'

// value: null = "driver default": the setting is removed (or NVIDIA's own per-game value is restored).
const opt = (k, value) => ({ k, value })
const SETTINGS = {
  shaderCache: { id: 0x00AC8497, scopes: ['global'], options: [opt('default', null), opt('gb10', 0x2800), opt('gb100', 0x19000), opt('unlimited', 0xffffffff)] },
  powerMode: { id: 0x1057EB71, scopes: ['global', 'game'], cautionGlobal: true, options: [opt('default', null), opt('optimal', 5), opt('adaptive', 0), opt('max', 1)] },
  textureQuality: { id: 0x00CE2691, scopes: ['global'], options: [opt('default', null), opt('highQuality', 0xfffffff6), opt('quality', 0), opt('performance', 0x0a), opt('highPerformance', 0x14)] },
  frameCap: { id: 0x10835002, scopes: ['game'], range: [30, 1000], options: [opt('default', null), opt('off', 0)] },
  // The model choice only takes effect with the override switched on, so the two are written and removed together.
  dlssModel: { id: 0x10E41DF3, scopes: ['game'], with: { id: 0x10E41E01, value: 1 }, options: [opt('default', null), opt('latest', 0x00ffffff)] },
}
const idsOf = key => { const s = SETTINGS[key]; return s.with ? [s.id, s.with.id] : [s.id] }
const allIds = scope => Object.keys(SETTINGS).filter(k => SETTINGS[k].scopes.includes(scope)).flatMap(idsOf)

/** The number to write for a choice, or undefined when the choice is not one this app may write. */
function valueFor(key, choice) {
  const s = SETTINGS[key]
  if (!s) return undefined
  const o = s.options.find(x => x.k === choice)
  if (o) return o.value
  if (s.range && Number.isInteger(choice) && choice >= s.range[0] && choice <= s.range[1]) return choice
  return undefined
}

/** A stored value -> the choice it is: an option key, a number (frame cap), or 'other' for a value this app does not offer. */
function choiceFor(key, reading) {
  const s = SETTINGS[key]
  if (!s || !reading) return null
  if (!reading.set) return 'default'
  const o = s.options.find(x => x.value === reading.value)
  if (o) return o.k
  if (s.range && reading.value >= s.range[0] && reading.value <= s.range[1]) return reading.value
  return 'other'
}

// Struct sizes (nvapi.h): NVDRS_SETTING_V1 12320 bytes, NVDRS_APPLICATION_V4 20492, NVDRS_PROFILE_V1 4116. version = size | (v << 16).
const SOURCE = `
using System; using System.Runtime.InteropServices;
public static class JjNv {
  [DllImport("nvapi64.dll", EntryPoint = "nvapi_QueryInterface", CallingConvention = CallingConvention.Cdecl)] static extern IntPtr QI(uint id);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int F0();
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FOut(out IntPtr h);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FH(IntPtr h);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FHOut(IntPtr s, out IntPtr h);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FHH(IntPtr s, IntPtr p);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FHHP(IntPtr s, IntPtr p, IntPtr data);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FHHU(IntPtr s, IntPtr p, uint id);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FGet(IntPtr s, IntPtr p, uint id, IntPtr setting);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FFindApp(IntPtr s, IntPtr name, out IntPtr p, IntPtr app);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FCreateProfile(IntPtr s, IntPtr info, out IntPtr p);

  const int SETTING = 12320, APP = 20492, PROFILE = 4116;
  static IntPtr session = IntPtr.Zero;
  public static int Status = 0;
  static T Fn<T>(uint id) { IntPtr p = QI(id); if (p == IntPtr.Zero) throw new Exception("nvapi function missing " + id.ToString("x8")); return (T)(object)Marshal.GetDelegateForFunctionPointer(p, typeof(T)); }
  static IntPtr Alloc(int n) { IntPtr p = Marshal.AllocHGlobal(n); for (int i = 0; i + 4 <= n; i += 4) Marshal.WriteInt32(p, i, 0); return p; }
  static void Text(IntPtr p, int at, string s) { if (s.Length > 2047) s = s.Substring(0, 2047); for (int i = 0; i < s.Length; i++) Marshal.WriteInt16(p, at + i * 2, (short)s[i]); }
  static string Read(IntPtr p, int at) { return Marshal.PtrToStringUni(new IntPtr(p.ToInt64() + at)); }

  public static int Open() {
    Status = Fn<F0>(0x0150e828)(); if (Status != 0) return Status;
    Status = Fn<FOut>(0x0694d52e)(out session); if (Status != 0) return Status;
    Status = Fn<FH>(0x375dbd6b)(session); return Status;
  }
  public static void Close() { if (session != IntPtr.Zero) { Fn<FH>(0xdad9cff8)(session); session = IntPtr.Zero; } }
  public static int Save() { Status = Fn<FH>(0xfcbc7e14)(session); return Status; }

  // "" = the global profile. Otherwise the profile that lists this program, or zero when none does.
  public static IntPtr Profile(string exe) {
    IntPtr h = IntPtr.Zero;
    if (exe == "") { Status = Fn<FHOut>(0xda8466a0)(session, out h); return Status == 0 ? h : IntPtr.Zero; }
    IntPtr name = Alloc(4096), app = Alloc(APP);
    try { Text(name, 0, exe); Marshal.WriteInt32(app, 0, APP | (4 << 16)); Status = Fn<FFindApp>(0xeee566b2)(session, name, out h, app); return Status == 0 ? h : IntPtr.Zero; }
    finally { Marshal.FreeHGlobal(name); Marshal.FreeHGlobal(app); }
  }
  public static IntPtr Create(string profile, string exe) {
    IntPtr info = Alloc(PROFILE), app = Alloc(APP), h = IntPtr.Zero;
    try {
      Marshal.WriteInt32(info, 0, PROFILE | (1 << 16)); Text(info, 4, profile); Marshal.WriteInt32(info, 4100, 1);
      Status = Fn<FCreateProfile>(0xcc176068)(session, info, out h); if (Status != 0) return IntPtr.Zero;
      Marshal.WriteInt32(app, 0, APP | (4 << 16)); Text(app, 8, exe); Text(app, 4104, profile);
      Status = Fn<FHHP>(0x4347a9de)(session, h, app);
      if (Status != 0) { int failed = Status; Fn<FHH>(0x17093206)(session, h); Status = failed; return IntPtr.Zero; }
      return h;
    } finally { Marshal.FreeHGlobal(info); Marshal.FreeHGlobal(app); }
  }
  // { status, set here by the user, has a value NVIDIA ships, value }
  public static long[] Get(IntPtr p, uint id, bool global) {
    IntPtr s = Alloc(SETTING);
    try {
      Marshal.WriteInt32(s, 0, SETTING | (1 << 16));
      int status = Fn<FGet>(0x73bf8338)(session, p, id, s);
      if (status != 0) return new long[] { status, 0, 0, 0 };
      int location = Marshal.ReadInt32(s, 4108), predefined = Marshal.ReadInt32(s, 4112), shipped = Marshal.ReadInt32(s, 4116);
      bool here = location == 0 || (global && location == 2);
      return new long[] { 0, here && predefined == 0 ? 1 : 0, shipped != 0 ? 1 : 0, (uint)Marshal.ReadInt32(s, 8220) };
    } finally { Marshal.FreeHGlobal(s); }
  }
  public static int Set(IntPtr p, uint id, uint value) {
    IntPtr s = Alloc(SETTING);
    try {
      Marshal.WriteInt32(s, 0, SETTING | (1 << 16)); Marshal.WriteInt32(s, 4100, unchecked((int)id)); Marshal.WriteInt32(s, 8220, unchecked((int)value));
      Status = Fn<FHHP>(0x577dd202)(session, p, s); return Status;
    } finally { Marshal.FreeHGlobal(s); }
  }
  public static int Delete(IntPtr p, uint id) { Status = Fn<FHHU>(0xe4a26362)(session, p, id); return Status; }
  public static int Restore(IntPtr p, uint id) { Status = Fn<FHHU>(0x53f0381e)(session, p, id); return Status; }
  // Removes a profile only when it carries the name given (one this app made), is not NVIDIA's and holds no setting.
  public static bool DeleteIfEmpty(IntPtr p, string name) {
    IntPtr info = Alloc(PROFILE);
    try {
      Marshal.WriteInt32(info, 0, PROFILE | (1 << 16));
      if (Fn<FHHP>(0x61cd6fd6)(session, p, info) != 0) return false;
      if (Read(info, 4) != name || Marshal.ReadInt32(info, 4104) != 0 || Marshal.ReadInt32(info, 4112) != 0) return false;
      Status = Fn<FHH>(0x17093206)(session, p); return Status == 0;
    } finally { Marshal.FreeHGlobal(info); }
  }
}`

const SETTING_NOT_FOUND = -160, NOT_ADMIN = -137

/**
 * targets: [{ exe: '' | full path, ids: [setting ids to read back], writes?: [{ id, value: number|null, shipped?: bool }],
 *             create?: profile name to make when the program has none, removeEmpty?: profile name to remove when left empty }]
 */
function buildScript(targets) {
  const json = JSON.stringify({ targets }).replace(/'/g, "''")
  return `$ErrorActionPreference='Stop'
function Emit($o) { '${MARK}' + ($o | ConvertTo-Json -Compress -Depth 6) }
try {
Add-Type -TypeDefinition @'
${SOURCE}
'@
$in = '${json}' | ConvertFrom-Json
if ([JjNv]::Open() -ne 0) { Emit @{ ok = $false; error = 'nvapi'; status = [JjNv]::Status }; return }
$done = @{}
$wrote = $false
foreach ($t in @($in.targets)) {
  if (-not $t.writes) { continue }
  $exe = [string]$t.exe
  $p = [JjNv]::Profile($exe)
  $made = $null; $removed = $false
  $needs = @($t.writes | Where-Object { $null -ne $_.value })
  if ($p -eq [IntPtr]::Zero -and $t.create -and $needs.Count) { $p = [JjNv]::Create([string]$t.create, $exe); if ($p -ne [IntPtr]::Zero) { $made = [string]$t.create; $wrote = $true } }
  $st = @()
  foreach ($w in @($t.writes)) {
    $id = [uint32]$w.id
    if ($p -eq [IntPtr]::Zero) { $code = if ($null -eq $w.value) { 0 } else { [JjNv]::Status } }
    elseif ($null -ne $w.value) { $code = [JjNv]::Set($p, $id, [uint32]$w.value); if ($code -eq 0) { $wrote = $true } }
    else {
      $code = if ($w.shipped) { [JjNv]::Restore($p, $id) } else { [JjNv]::Delete($p, $id) }
      if ($code -eq ${SETTING_NOT_FOUND}) { $code = 0 } elseif ($code -eq 0) { $wrote = $true }
    }
    $st += @{ id = $id; status = $code }
  }
  if ($t.removeEmpty -and $p -ne [IntPtr]::Zero) { $removed = [JjNv]::DeleteIfEmpty($p, [string]$t.removeEmpty); if ($removed) { $wrote = $true } }
  $done[$exe] = @{ made = $made; removed = $removed; writes = $st }
}
$save = 0
if ($wrote) { $save = [JjNv]::Save() }
[JjNv]::Close()
if ([JjNv]::Open() -ne 0) { Emit @{ ok = $false; error = 'nvapi'; status = [JjNv]::Status }; return }
$out = @()
foreach ($t in @($in.targets)) {
  $exe = [string]$t.exe
  $p = [JjNv]::Profile($exe)
  $vals = @()
  if ($p -ne [IntPtr]::Zero) { foreach ($i in @($t.ids)) { $g = [JjNv]::Get($p, [uint32]$i, ($exe -eq '')); $vals += @{ id = [uint32]$i; status = $g[0]; set = $g[1]; shipped = $g[2]; value = $g[3] } } }
  $d = $done[$exe]
  $out += @{ exe = $exe; found = ($p -ne [IntPtr]::Zero); made = $d.made; removed = [bool]$d.removed; writes = @($d.writes); values = $vals }
}
[JjNv]::Close()
Emit @{ ok = $true; save = $save; targets = $out }
} catch { Emit @{ ok = $false; error = 'failed'; message = [string]$_.Exception.Message } }
`
}

const arr = v => (Array.isArray(v) ? v : v == null ? [] : [v])

/** stdout -> { ok, error?, targets: { exe: { found, made, removed, writes: {id: status}, values: {id: {set, value, shipped}} } } } */
function parse(out) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return { ok: false, error: 'no-answer' }
  let o
  try { o = JSON.parse(line.slice(MARK.length)) } catch { return { ok: false, error: 'no-answer' } }
  if (!o || o.ok !== true) return { ok: false, error: (o && o.error) || 'failed', status: o && o.status, message: o && o.message }
  if (Number(o.save) !== 0) return { ok: false, error: Number(o.save) === NOT_ADMIN ? 'not-admin' : 'not-saved', status: Number(o.save) }
  const targets = {}
  for (const t of arr(o.targets)) {
    const values = {}
    for (const v of arr(t.values)) {
      if (!v || v.id == null) continue
      // a setting the profile does not hold is "not set", any other error is "not read"
      if (v.status === SETTING_NOT_FOUND) values[v.id] = { set: false, value: null, shipped: false }
      else if (v.status === 0) values[v.id] = { set: v.set === 1, value: Number(v.value), shipped: v.shipped === 1 }
    }
    if (!t.found) for (const id of arr(t.ids)) values[id] = { set: false, value: null, shipped: false }
    targets[t.exe] = { found: !!t.found, made: t.made || null, removed: !!t.removed, writes: Object.fromEntries(arr(t.writes).filter(Boolean).map(w => [w.id, Number(w.status)])), values }
  }
  return { ok: true, targets }
}

/** deps: { runPS(script, ms) -> { ok, out } } */
function create(deps) {
  async function exec(targets) {
    let r = null
    try { r = await deps.runPS(buildScript(targets), 60000) } catch { r = null }
    const p = parse(r && r.out)
    if (!p.ok) return p
    // a program with no profile has nothing set for it
    for (const t of targets) {
      const got = p.targets[t.exe] || (p.targets[t.exe] = { found: false, made: null, removed: false, writes: {}, values: {} })
      if (!got.found) for (const id of t.ids) got.values[id] = { set: false, value: null, shipped: false }
    }
    return p
  }
  const read = targets => exec(targets.map(t => ({ exe: t.exe, ids: t.ids })))
  const apply = targets => exec(targets)

  const undoHandler = {
    async read(c) {
      const r = await read([{ exe: c.scope, ids: [c.id] }])
      const v = r.ok && r.targets[c.scope].values[c.id]
      return v ? (v.set ? { exists: true, value: v.value } : { exists: false }) : { unknown: true }
    },
    async restore(c) {
      const value = c.before.exists ? c.before.value : null
      const r = await apply([{ exe: c.scope, ids: [c.id], writes: [{ id: c.id, value, shipped: !!c.before.shipped }], create: c.before.exists ? c.profile : undefined, removeEmpty: c.created || undefined }])
      const v = r.ok && r.targets[c.scope].values[c.id]
      return !!v && (c.before.exists ? v.set && v.value === c.before.value : !v.set)
    },
  }
  return { read, apply, undoHandler }
}

module.exports = { MARK, KIND, SETTINGS, SOURCE, NOT_ADMIN, SETTING_NOT_FOUND, idsOf, allIds, valueFor, choiceFor, buildScript, parse, create }
