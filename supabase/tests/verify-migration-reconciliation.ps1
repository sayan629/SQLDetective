<#
Offline by default. -RunReadOnly explicitly invokes psql. No migration SQL is
executed. The SQL is generated from local migration metadata and fixed queries.
#>
[CmdletBinding()]
param(
    [switch]$RunReadOnly,
    [switch]$EmitSql
)

$ErrorActionPreference = 'Stop'
if ($RunReadOnly -and $EmitSql) { throw 'Choose at most one output mode.' }
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$migrationDir = Join-Path $root 'supabase/migrations'
$files = @(
    '202612220001_phase10.sql'
    '202612230001_phase11.sql'
    '202612240001_phase12.sql'
    '202612240002_achievement_rls.sql'
    '202612240003_fix_case_validation.sql'
)
$source = @{}
foreach ($file in $files) {
    $source[$file] = Get-Content -Raw -LiteralPath (Join-Path $migrationDir $file)
}
function Quote-AuditSql([string]$Value) {
    return "'" + $Value.Replace("'", "''") + "'"
}
function ConvertTo-AuditSqlText([string]$Value) {
    $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Value))
    return "convert_from(decode('$encoded','base64'),'UTF8')"
}

$tables = [ordered]@{
    'public.profiles' = 'id:uuid display_name:text created_at:timestamptz updated_at:timestamptz leaderboard_key:uuid'
    'public.user_progress' = 'user_id:uuid xp:integer level:integer rank:text cases_completed:integer updated_at:timestamptz'
    'public.case_progress' = 'id:uuid user_id:uuid case_id:text status:text score:integer xp_earned:integer sql_attempts:integer validation_attempts:integer hint_count:integer objective_points:integer hint_points:integer query_points:integer completion_points:integer completion_hints_used:integer completion_sql_attempts:integer completion_validation_attempts:integer completion_objectives:integer started_at:timestamptz completed_at:timestamptz'
    'public.objective_progress' = 'id:uuid user_id:uuid case_id:text objective_id:text status:text hints_revealed:integer validation_attempts:integer xp_awarded:integer created_at:timestamptz completed_at:timestamptz'
    'public.achievements' = 'id:text name:text description:text icon:text rarity:text created_at:timestamptz'
    'public.user_achievements' = 'id:uuid user_id:uuid achievement_id:text case_id:text unlocked_at:timestamptz'
    'public.investigation_sessions' = 'id:uuid user_id:uuid case_id:text started_at:timestamptz last_activity_at:timestamptz completed_at:timestamptz sql_attempts:integer validation_attempts:integer hints_used:integer score:integer xp_earned:integer'
    'public.investigation_queries' = 'user_id:uuid fingerprint:text has_join:boolean first_seen_at:timestamptz'
    'private.objective_rules' = 'case_id:text objective_id:text expected_columns:jsonb expected_rows:jsonb prerequisites:text[] mandatory:boolean'
    'private.case_admins' = 'user_id:uuid'
    'public.managed_cases' = 'id:uuid slug:text document:jsonb status:text published_version:uuid created_at:timestamptz updated_at:timestamptz'
    'public.managed_case_versions' = 'id:uuid case_id:uuid version:integer document:jsonb created_at:timestamptz'
    'public.case_admin_audit' = 'id:uuid admin_id:uuid case_id:uuid action:text created_at:timestamptz'
}
# Counts are a screening check. Review the full definitions printed below.
# Order is primary key, foreign key, unique, check.
$constraintCounts = @{
    'public.profiles' = '1,1,1,1'
    'public.user_progress' = '1,1,0,3'
    'public.case_progress' = '1,1,1,10'
    'public.objective_progress' = '1,2,1,4'
    'public.achievements' = '1,0,0,1'
    'public.user_achievements' = '1,3,1,0'
    'public.investigation_sessions' = '1,2,0,5'
    'public.investigation_queries' = '1,1,0,1'
    'private.objective_rules' = '1,0,0,0'
    'private.case_admins' = '1,1,0,0'
    'public.managed_cases' = '1,1,1,2'
    'public.managed_case_versions' = '1,1,1,0'
    'public.case_admin_audit' = '1,2,0,0'
}
$tableValues = foreach ($name in $tables.Keys) {
    $rls = if ($name.StartsWith('public.')) { 'true' } else { 'false' }
    $count = $constraintCounts[$name]
    "($(Quote-AuditSql $name),$rls,$count)"
}
$allSource = ($files | ForEach-Object { $source[$_] }) -join "`n"
$columnValues = foreach ($name in $tables.Keys) {
    $tablePattern = '(?ims)create\s+table\s+' + [regex]::Escape($name) + '\s*\((?<body>.*?)\);'
    $tableMatch = [regex]::Match($allSource, $tablePattern)
    if (-not $tableMatch.Success) { throw "Cannot extract table: $name" }
    $localColumns = @{}
    foreach ($m in [regex]::Matches($tableMatch.Groups['body'].Value,
        '(?im)^[ \t]*(?<col>[a-z_]\w*)[ \t]+(?<type>uuid|text\[\]|text|integer|boolean|jsonb|timestamptz)(?=[ \t,\r\n])')) {
        $localColumns[$m.Groups['col'].Value] = $m.Groups['type'].Value.ToLowerInvariant()
    }
    if ($name -eq 'public.profiles') { $localColumns['leaderboard_key'] = 'uuid' }
    $manifestColumns = $tables[$name].Split(' ')
    if ($localColumns.Count -ne $manifestColumns.Count) { throw "Column count changed: $name" }
    foreach ($column in $tables[$name].Split(' ')) {
        $part = $column.Split(':')
        if ($localColumns[$part[0]] -ne $part[1]) { throw "Column type changed: $name.$($part[0])" }
        $columnPattern = '(?im)^[ \t]*' + [regex]::Escape($part[0]) + '[ \t]+(?<rest>[^\r\n]*)'
        $columnMatch = [regex]::Match($tableMatch.Groups['body'].Value, $columnPattern)
        if ($name -eq 'public.profiles' -and $part[0] -eq 'leaderboard_key') {
            if ($source[$files[1]] -notmatch '(?i)alter\s+table\s+public\.profiles\s+add\s+column\s+leaderboard_key\s+uuid\s+not\s+null\s+default\s+gen_random_uuid\(\)') {
                throw 'Cannot extract leaderboard_key definition.'
            }
            $rest = 'uuid not null default gen_random_uuid()'
        } elseif ($columnMatch.Success) {
            $rest = $columnMatch.Groups['rest'].Value
        } else { throw "Cannot extract column: $name.$($part[0])" }
        $notNull = if ($rest -match '(?i)\b(not\s+null|primary\s+key)\b') { 'true' } else { 'false' }
        $default = 'NULL::text'
        if ($rest -match "(?i)\bdefault\s+(?<value>'[^']*'|gen_random_uuid\(\)|now\(\)|[0-9]+|true|false)") {
            $literal = $Matches['value']
            if ($literal.StartsWith("'")) { $literal += '::' + $part[1] }
            $default = Quote-AuditSql $literal
        } elseif ($rest -match '(?i)\bdefault\b') { throw "Unsupported default: $name.$($part[0])" }
        "($(Quote-AuditSql $name),$(Quote-AuditSql $part[0]),$(Quote-AuditSql $part[1]),$notNull,$default)"
    }
}

# Explicit signatures, return types, and intended effective client access.
$functions = @(
    @{ Sig='public.handle_new_user()'; Ret='trigger'; Access='none' }
    @{ Sig='private.rank_for_level(integer)'; Ret='text'; Access='none' }
    @{ Sig='private.ensure_case_session_base(uuid,text)'; Ret='uuid'; Access='none' }
    @{ Sig='private.refresh_achievements(uuid,text)'; Ret='void'; Access='none' }
    @{ Sig='private.check_result(jsonb,jsonb,jsonb,jsonb,boolean)'; Ret='text'; Access='none' }
    @{ Sig='public.record_query_attempt(text,text,boolean,boolean)'; Ret='void'; Access='auth' }
    @{ Sig='public.reveal_objective_hint(text,text,text)'; Ret='integer'; Access='auth' }
    @{ Sig='public.submit_objective_result(text,text,jsonb,jsonb,boolean)'; Ret='jsonb'; Access='auth' }
    @{ Sig='public.global_leaderboard(text,integer,integer)'; Ret='jsonb'; Access='both' }
    @{ Sig='public.is_case_admin()'; Ret='boolean'; Access='auth' }
    @{ Sig='private.validate_case_document(jsonb)'; Ret='void'; Access='none' }
    @{ Sig='public.manage_case(text,uuid,text,jsonb)'; Ret='uuid'; Access='auth' }
    @{ Sig='public.published_cases()'; Ret='TABLE(version_id uuid, slug text, document jsonb)'; Access='both' }
    @{ Sig='public.managed_case_version(uuid)'; Ret='jsonb'; Access='both' }
    @{ Sig='private.ensure_case_session(uuid,text)'; Ret='uuid'; Access='none' }
    @{ Sig='public.admin_dashboard_counts()'; Ret='jsonb'; Access='auth' }
)
$functionPattern = '(?is)\bcreate\s+(?:or\s+replace\s+)?function\s+(?<name>(?:public|private)\.\w+)\s*\((?<args>.*?)\)\s*returns\b(?<head>.*?)\bas\s+\$\$(?<body>.*?)\$\$'
$definitions = @{}
$definitionCount = 0
foreach ($file in $files) {
    foreach ($match in [regex]::Matches($source[$file], $functionPattern)) {
        $name = $match.Groups['name'].Value
        if ($file -eq $files[0] -and $name -eq 'private.ensure_case_session') {
            $name = 'private.ensure_case_session_base'
        }
        $definitions[$name] = @{
            Head = $match.Groups['head'].Value
            Body = $match.Groups['body'].Value.Replace("`r", '').Trim()
            Args = $match.Groups['args'].Value
        }
        $definitionCount++
    }
}
if ($definitionCount -ne 17 -or $definitions.Count -ne $functions.Count) {
    throw 'Function extraction count changed. Review the migration parser.'
}
$functionValues = foreach ($entry in $functions) {
    $name = $entry.Sig.Split('(')[0]
    if (-not $definitions.ContainsKey($name)) { throw "Missing definition: $name" }
    $definition = $definitions[$name]
    $argTypes = @()
    if ($definition.Args.Trim()) {
        foreach ($arg in $definition.Args.Split(',')) {
            if ($arg -notmatch '^\s*\w+\s+(?<type>\w+)(?:\s|$)') { throw "Unsupported argument: $name" }
            $argTypes += $Matches['type'].ToLowerInvariant()
        }
    }
    $expectedArgs = $entry.Sig.Substring($entry.Sig.IndexOf('(') + 1).TrimEnd(')')
    if (($argTypes -join ',') -ne $expectedArgs) { throw "Signature changed: $name" }
    if ($definition.Head -notmatch '(?is)^\s*(?<ret>.*?)\s+language\b') { throw "Return type not found: $name" }
    if (($Matches['ret'] -replace '\s','').ToLowerInvariant() -ne ($entry.Ret -replace '\s','').ToLowerInvariant()) {
        throw "Return type changed: $name"
    }
    $definer = if ($definition.Head -match '(?i)\bsecurity\s+definer\b') { 'true' } else { 'false' }
    $vol = if ($definition.Head -match '(?i)\bimmutable\b') { 'i' } elseif ($definition.Head -match '(?i)\bstable\b') { 's' } else { 'v' }
    $anon = if ($entry.Access -eq 'both') { 'true' } else { 'false' }
    $auth = if ($entry.Access -ne 'none') { 'true' } else { 'false' }
    $body = ConvertTo-AuditSqlText $definition.Body
    $language = if ($definition.Head -match '(?i)\blanguage\s+(sql|plpgsql)\b') { $Matches[1].ToLowerInvariant() } else { throw "Missing language: $name" }
    $argNames = @()
    if ($definition.Args.Trim()) {
        foreach ($arg in $definition.Args.Split(',')) { $argNames += ($arg.Trim() -split '\s+')[0] }
    }
    $argArray = 'ARRAY[' + (($argNames | ForEach-Object { Quote-AuditSql $_ }) -join ',') + ']::text[]'
    $defaults = [regex]::Matches($definition.Args, '(?i)\bdefault\b').Count
    $defaultLiterals = foreach ($m in [regex]::Matches($definition.Args, "(?i)\bdefault\s+(''|true|false|[0-9]+)")) {
        $value = $m.Groups[1].Value
        if ($value -eq "''") { "''::text" } else { $value.ToLowerInvariant() }
    }
    if (@($defaultLiterals | Where-Object { $null -ne $_ }).Count -ne $defaults) {
        throw "Unsupported argument default: $name"
    }
    $defaultSql = if ($defaults) { Quote-AuditSql ($defaultLiterals -join ', ') } else { 'NULL::text' }
    "($(Quote-AuditSql $entry.Sig),$(Quote-AuditSql $entry.Ret),$definer,'$vol',$anon,$auth,$body,'$language',$argArray,$defaults,$defaultSql)"
}

$policyPattern = '(?is)\bcreate\s+policy\s+(?<name>\w+)\s+on\s+(?<table>(?:public|private)\.\w+)\s+for\s+(?<cmd>select|insert|update|delete|all)\s+to\s+(?<role>\w+)'
$policyValues = foreach ($file in $files) {
    foreach ($match in [regex]::Matches($source[$file], $policyPattern)) {
        $command = @{ select='r'; insert='a'; update='w'; delete='d'; all='*' }[$match.Groups['cmd'].Value.ToLowerInvariant()]
        "($(Quote-AuditSql $match.Groups['table'].Value),$(Quote-AuditSql $match.Groups['name'].Value),'$command',$(Quote-AuditSql $match.Groups['role'].Value))"
    }
}
if (@($policyValues).Count -ne 12) { throw 'Policy extraction count changed. Review the parser.' }
if ([regex]::Matches($allSource, '(?i)\bcreate\s+policy\b').Count -ne @($policyValues).Count) {
    throw 'A policy was not extracted.'
}
$indexPattern = '(?im)^\s*create\s+(?<unique>unique\s+)?index\s+(?<name>\w+)\s+on\s+(?<table>(?:public|private)\.\w+)'
$indexValues = foreach ($file in $files) {
    foreach ($match in [regex]::Matches($source[$file], $indexPattern)) {
        $unique = if ($match.Groups['unique'].Success) { 'true' } else { 'false' }
        "($(Quote-AuditSql ('public.' + $match.Groups['name'].Value)),$(Quote-AuditSql $match.Groups['table'].Value),$unique)"
    }
}
if (@($indexValues).Count -ne 6) { throw 'Index extraction count changed. Review the parser.' }
if ([regex]::Matches($allSource, '(?im)^\s*create\s+(?:unique\s+)?index\b').Count -ne @($indexValues).Count) {
    throw 'An index was not extracted.'
}

$ruleInsert = [regex]::Match($source[$files[0]], '(?is)insert\s+into\s+private\.objective_rules\s*\([^)]*\)\s*values\s*(?<rows>.*?);')
$seedPattern = "\('([^']*)','([^']*)','([^']*)','([^']*)','([^']*)'\)"
$ruleMatches = [regex]::Matches($ruleInsert.Groups['rows'].Value, $seedPattern)
if (-not $ruleInsert.Success -or $ruleMatches.Count -ne 6) { throw 'Rule seed extraction failed.' }
$ruleValues = foreach ($match in $ruleMatches) {
    $v = @(foreach ($i in 1..5) { Quote-AuditSql $match.Groups[$i].Value })
    "($($v[0]),$($v[1]),$($v[2])::jsonb,$($v[3])::jsonb,$($v[4])::text[])"
}
$achievementInsert = [regex]::Match($source[$files[0]], '(?is)insert\s+into\s+public\.achievements\s*\([^)]*\)\s*values\s*(?<rows>.*?);')
$achievementMatches = [regex]::Matches($achievementInsert.Groups['rows'].Value, $seedPattern)
if (-not $achievementInsert.Success -or $achievementMatches.Count -ne 8) { throw 'Achievement seed extraction failed.' }
$achievementValues = foreach ($match in $achievementMatches) {
    $v = @(foreach ($i in 1..5) { Quote-AuditSql $match.Groups[$i].Value })
    '(' + ($v -join ',') + ')'
}

# Check each generated VALUES row without invoking a SQL parser or database.
function Test-AuditValues {
    param([string]$Name, [string[]]$Rows, [int]$Arity)
    foreach ($row in $Rows) {
        $paren = 0; $bracket = 0; $commas = 0; $quoted = $false
        for ($i = 0; $i -lt $row.Length; $i++) {
            $ch = $row[$i]
            if ($quoted) {
                if ($ch -eq [char]39) {
                    if ($i + 1 -lt $row.Length -and $row[$i + 1] -eq [char]39) { $i++ }
                    else { $quoted = $false }
                }
                continue
            }
            if ($ch -eq [char]39) { $quoted = $true; continue }
            if ($ch -eq '(') { $paren++ }
            elseif ($ch -eq ')') { $paren-- }
            elseif ($ch -eq '[') { $bracket++ }
            elseif ($ch -eq ']') { $bracket-- }
            elseif ($ch -eq ',' -and $paren -eq 1 -and $bracket -eq 0) { $commas++ }
            if ($paren -lt 0 -or $bracket -lt 0) { throw "Unbalanced VALUES row: $Name" }
        }
        if ($quoted -or $paren -ne 0 -or $bracket -ne 0 -or $commas + 1 -ne $Arity) {
            throw "Invalid VALUES row: $Name"
        }
    }
}
Test-AuditValues 'tables' $tableValues 6
Test-AuditValues 'columns' $columnValues 5
Test-AuditValues 'functions' $functionValues 11
Test-AuditValues 'policies' $policyValues 4
Test-AuditValues 'indexes' $indexValues 3
Test-AuditValues 'rules' $ruleValues 5
Test-AuditValues 'achievements' $achievementValues 5

$sql = @'
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '30s';
SELECT current_database() AS database_name, current_user AS audit_role,
       current_setting('transaction_read_only') AS read_only;

WITH e(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__)
SELECT 'TABLE' AS check_type, e.name,
       CASE WHEN c.oid IS NULL OR c.relkind NOT IN ('r','p')
              OR c.relrowsecurity IS DISTINCT FROM e.rls
              OR c.relforcerowsecurity THEN 'FAIL' ELSE 'PASS' END AS result,
       c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) AS owner
FROM e LEFT JOIN pg_class c ON c.oid = to_regclass(e.name)
ORDER BY e.name;

WITH e(tbl, col, typ, not_null, default_expr) AS (VALUES __COLUMNS__)
SELECT 'COLUMN' AS check_type, e.tbl, e.col,
       CASE WHEN a.attnum IS NULL OR a.atttypid IS DISTINCT FROM to_regtype(e.typ)::oid
         OR a.attnotnull IS DISTINCT FROM e.not_null
         OR pg_get_expr(d.adbin,d.adrelid) IS DISTINCT FROM e.default_expr
            THEN 'FAIL' ELSE 'PASS' END AS result,
       format_type(a.atttypid,a.atttypmod) AS actual_type,
       a.attnotnull, pg_get_expr(d.adbin,d.adrelid) AS default_expr
FROM e LEFT JOIN pg_attribute a ON a.attrelid=to_regclass(e.tbl)
  AND a.attname=e.col AND a.attnum>0 AND NOT a.attisdropped
LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
ORDER BY e.tbl,e.col;

WITH e(tbl, col, typ, not_null, default_expr) AS (VALUES __COLUMNS__)
SELECT 'EXTRA_COLUMN' AS check_type, s.tbl, a.attname, 'PARTIAL' AS result
FROM (SELECT DISTINCT tbl FROM e) s
JOIN pg_attribute a ON a.attrelid=to_regclass(s.tbl)
LEFT JOIN e ON e.tbl=s.tbl AND e.col=a.attname
WHERE a.attnum>0 AND NOT a.attisdropped AND e.col IS NULL;

WITH e(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__)
SELECT 'CONSTRAINT_COUNTS' AS check_type, e.name,
       CASE WHEN count(c.oid) FILTER (WHERE c.contype='p')=e.pk
         AND count(c.oid) FILTER (WHERE c.contype='f')=e.fk
         AND count(c.oid) FILTER (WHERE c.contype='u')=e.uq
         AND count(c.oid) FILTER (WHERE c.contype='c')=e.ck
         AND coalesce(bool_and(c.convalidated),true)
         AND count(c.oid) FILTER (WHERE c.contype NOT IN ('p','f','u','c','n'))=0
       THEN 'PASS' ELSE 'FAIL' END AS result
FROM e LEFT JOIN pg_constraint c ON c.conrelid=to_regclass(e.name)
GROUP BY e.name,e.pk,e.fk,e.uq,e.ck ORDER BY e.name;

WITH e(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__)
SELECT 'CONSTRAINT_REVIEW' AS check_type, e.name, c.conname, c.convalidated,
       c.condeferrable, pg_get_constraintdef(c.oid,true) AS definition
FROM e JOIN pg_constraint c ON c.conrelid=to_regclass(e.name)
ORDER BY e.name,c.conname;

WITH e(name, tbl, is_unique) AS (VALUES __INDEXES__)
SELECT 'INDEX' AS check_type, e.name,
       CASE WHEN i.indexrelid IS NULL OR i.indrelid IS DISTINCT FROM to_regclass(e.tbl)::oid
         OR i.indisunique IS DISTINCT FROM e.is_unique OR NOT i.indisvalid OR NOT i.indisready
       THEN 'FAIL' ELSE 'PASS' END AS result,
       CASE WHEN i.indexrelid IS NOT NULL THEN pg_get_indexdef(i.indexrelid) END AS definition
FROM e LEFT JOIN pg_index i ON i.indexrelid=to_regclass(e.name) ORDER BY e.name;

WITH e(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__)
SELECT 'INDEX_REVIEW' AS check_type, e.name, i.indisvalid, i.indisready,
       pg_get_indexdef(i.indexrelid) AS definition
FROM e JOIN pg_index i ON i.indrelid=to_regclass(e.name) ORDER BY e.name,i.indexrelid;

WITH e(tbl, policy, cmd, role_name) AS (VALUES __POLICIES__)
SELECT 'POLICY' AS check_type, e.tbl,e.policy,
       CASE WHEN p.oid IS NULL OR p.polcmd::text IS DISTINCT FROM e.cmd
         OR NOT p.polpermissive OR p.polroles IS DISTINCT FROM
           ARRAY[(SELECT oid FROM pg_roles WHERE rolname=e.role_name)]::oid[]
       THEN 'FAIL' ELSE 'PRESENT' END AS result,
       pg_get_expr(p.polqual,p.polrelid) AS using_expr,
       pg_get_expr(p.polwithcheck,p.polrelid) AS check_expr
FROM e LEFT JOIN pg_policy p ON p.polrelid=to_regclass(e.tbl) AND p.polname=e.policy
ORDER BY e.tbl,e.policy;

WITH t(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__),
     e(tbl, policy, cmd, role_name) AS (VALUES __POLICIES__)
SELECT 'EXTRA_POLICY' AS check_type,t.name,p.polname,'FAIL' AS result
FROM t JOIN pg_policy p ON p.polrelid=to_regclass(t.name)
LEFT JOIN e ON e.tbl=t.name AND e.policy=p.polname WHERE e.policy IS NULL;

WITH e(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__),
     roles(role_name) AS (VALUES ('anon'),('authenticated')),
     privs(priv) AS (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),
       ('TRUNCATE'),('REFERENCES'),('TRIGGER'))
SELECT 'TABLE_GRANT_MISMATCH' AS check_type,e.name,r.role_name,v.priv
FROM e JOIN pg_class c ON c.oid=to_regclass(e.name)
CROSS JOIN roles r CROSS JOIN privs v
WHERE has_table_privilege(r.role_name::name,c.oid,v.priv) IS DISTINCT FROM
      (e.name LIKE 'public.%' AND r.role_name='authenticated' AND v.priv='SELECT');

WITH e(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__),
     roles(role_name) AS (VALUES ('anon'),('authenticated')),
     privs(priv) AS (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES'))
SELECT 'COLUMN_GRANT_MISMATCH' AS check_type,e.name,a.attname,r.role_name,v.priv
FROM e JOIN pg_class c ON c.oid=to_regclass(e.name)
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
CROSS JOIN roles r CROSS JOIN privs v
WHERE has_column_privilege(r.role_name::name,c.oid,a.attnum,v.priv) IS DISTINCT FROM
      ((e.name LIKE 'public.%' AND r.role_name='authenticated' AND v.priv='SELECT')
       OR (e.name='public.profiles' AND a.attname='display_name'
           AND r.role_name='authenticated' AND v.priv='UPDATE'));

-- Inspect direct ACLs too, including grants to unexpected roles.
WITH e(name, rls, pk, fk, uq, ck) AS (VALUES __TABLES__),
grants AS (
  SELECT e.name, c.relowner, NULL::text AS col, a.*
  FROM e JOIN pg_class c ON c.oid=to_regclass(e.name)
  CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
  UNION ALL
  SELECT e.name, c.relowner, att.attname::text AS col, a.*
  FROM e JOIN pg_class c ON c.oid=to_regclass(e.name)
  JOIN pg_attribute att ON att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped
  CROSS JOIN LATERAL aclexplode(att.attacl) a
)
SELECT 'RELATION_ACL_REVIEW' AS check_type,name,col,
       CASE WHEN grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(grantee)::text END AS grantee,
       privilege_type,is_grantable,
       CASE WHEN grantee=relowner THEN 'OWNER'
         WHEN grantee<>0 AND pg_get_userbyid(grantee)='service_role' THEN 'REVIEW'
         WHEN grantee<>0 AND pg_get_userbyid(grantee)='authenticated' AND NOT is_grantable
           AND name LIKE 'public.%' AND privilege_type='SELECT' THEN 'EXPECTED'
         WHEN grantee<>0 AND pg_get_userbyid(grantee)='authenticated' AND NOT is_grantable
           AND name='public.profiles' AND col='display_name' AND privilege_type='UPDATE' THEN 'EXPECTED'
         ELSE 'FAIL' END AS result
FROM grants ORDER BY name,col,grantee,privilege_type;

WITH e(sig, ret, definer, vol, anon_ok, auth_ok, body, lang, argnames, defaults, default_expr) AS (VALUES __FUNCTIONS__)
SELECT 'FUNCTION' AS check_type,e.sig,
       CASE WHEN p.oid IS NULL THEN 'FAIL'
         WHEN p.prosecdef IS DISTINCT FROM e.definer OR p.provolatile::text <> e.vol
           OR pg_get_function_result(p.oid) IS DISTINCT FROM e.ret
           OR btrim(replace(p.prosrc,chr(13),''),E' \t\n') IS DISTINCT FROM e.body
           OR l.lanname::text IS DISTINCT FROM e.lang
           OR coalesce(p.proargnames[1:p.pronargs],ARRAY[]::text[]) IS DISTINCT FROM e.argnames
           OR p.pronargdefaults IS DISTINCT FROM e.defaults
           OR pg_get_expr(p.proargdefaults,0) IS DISTINCT FROM e.default_expr
           OR NOT EXISTS (SELECT 1 FROM pg_options_to_table(p.proconfig) o
             WHERE o.option_name='search_path' AND btrim(replace(o.option_value,'"',''))='')
           OR (has_schema_privilege('anon',p.pronamespace,'USAGE') AND
               has_function_privilege('anon',p.oid,'EXECUTE')) IS DISTINCT FROM e.anon_ok
           OR (has_schema_privilege('authenticated',p.pronamespace,'USAGE') AND
               has_function_privilege('authenticated',p.oid,'EXECUTE')) IS DISTINCT FROM e.auth_ok
           OR p.proisstrict OR p.proleakproof OR p.proparallel<>'u' OR p.prokind<>'f'
           OR l.lanname NOT IN ('sql','plpgsql')
         THEN 'FAIL'
         WHEN coalesce(cardinality(p.proconfig),0)<>1 THEN 'PARTIAL'
         ELSE 'PASS' END AS result,
       pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.provolatile, l.lanname,
       pg_get_function_identity_arguments(p.oid) AS identity_args,
       pg_get_function_result(p.oid) AS return_type,
       p.proargnames, p.pronargdefaults, md5(e.body) AS expected_body_hash,
       md5(btrim(replace(p.prosrc,chr(13),''),E' \t\n')) AS hosted_body_hash
FROM e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
LEFT JOIN pg_language l ON l.oid=p.prolang ORDER BY e.sig;

WITH e(sig, ret, definer, vol, anon_ok, auth_ok, body, lang, argnames, defaults, default_expr) AS (VALUES __FUNCTIONS__)
SELECT 'FUNCTION_ACL_REVIEW' AS check_type,e.sig,
       CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS grantee,
       a.privilege_type,a.is_grantable,
       CASE WHEN a.grantee=p.proowner THEN 'OWNER'
         WHEN a.grantee<>0 AND pg_get_userbyid(a.grantee)='service_role' THEN 'REVIEW'
         WHEN a.grantee<>0 AND pg_get_userbyid(a.grantee)='anon' AND e.anon_ok AND NOT a.is_grantable THEN 'EXPECTED'
         WHEN a.grantee<>0 AND pg_get_userbyid(a.grantee)='authenticated' AND e.auth_ok AND NOT a.is_grantable THEN 'EXPECTED'
         WHEN a.grantee=0 AND e.sig LIKE 'private.%' THEN 'REVIEW'
         ELSE 'FAIL' END AS result
FROM e JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
WHERE a.privilege_type='EXECUTE' ORDER BY e.sig,grantee;

WITH e(sig, ret, definer, vol, anon_ok, auth_ok, body, lang, argnames, defaults, default_expr) AS (VALUES __FUNCTIONS__)
SELECT DISTINCT 'EXTRA_OVERLOAD' AS check_type,n.nspname,p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,'FAIL' AS result
FROM e JOIN pg_proc wanted ON wanted.oid=to_regprocedure(e.sig)
JOIN pg_proc p ON p.pronamespace=wanted.pronamespace AND p.proname=wanted.proname
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE NOT EXISTS (SELECT 1 FROM e x WHERE to_regprocedure(x.sig)::oid=p.oid);

SELECT 'PRIVATE_SCHEMA' AS check_type,r.role_name,
       CASE WHEN n.oid IS NULL OR has_schema_privilege(r.role_name::name,n.oid,'USAGE')
         OR has_schema_privilege(r.role_name::name,n.oid,'CREATE') THEN 'FAIL' ELSE 'PASS' END AS result
FROM (VALUES ('anon'),('authenticated')) r(role_name)
LEFT JOIN pg_namespace n ON n.nspname='private';

SELECT 'AUTH_TRIGGER' AS check_type,
       CASE WHEN t.oid IS NULL OR t.tgfoid IS DISTINCT FROM
         to_regprocedure('public.handle_new_user()')::oid
         OR t.tgenabled NOT IN ('O','A') OR t.tgtype<>5 OR t.tgqual IS NOT NULL
         OR t.tgnargs<>0 OR t.tgconstraint<>0
       THEN 'FAIL' ELSE 'PASS' END AS result,
       CASE WHEN t.oid IS NOT NULL THEN pg_get_triggerdef(t.oid,true) END AS definition
FROM (SELECT 1) anchor LEFT JOIN pg_trigger t ON t.tgrelid=to_regclass('auth.users')
  AND t.tgname='on_auth_user_created' AND NOT t.tgisinternal;

WITH e(case_id, objective_id, cols, rows_data, prerequisites) AS (VALUES __RULES__)
SELECT 'BUILTIN_RULE' AS check_type,e.objective_id,
       CASE WHEN r.objective_id IS NULL OR r.case_id IS DISTINCT FROM e.case_id
         OR r.expected_columns IS DISTINCT FROM e.cols OR r.expected_rows IS DISTINCT FROM e.rows_data
         OR r.prerequisites IS DISTINCT FROM e.prerequisites OR r.mandatory IS DISTINCT FROM true
       THEN 'FAIL' ELSE 'PASS' END AS result
FROM e LEFT JOIN private.objective_rules r ON r.objective_id=e.objective_id
ORDER BY e.objective_id;

WITH e(id, name, description, icon, rarity) AS (VALUES __ACHIEVEMENTS__)
SELECT 'ACHIEVEMENT_SEED' AS check_type,e.id,
       CASE WHEN a.id IS NULL OR a.name IS DISTINCT FROM e.name
         OR a.description IS DISTINCT FROM e.description OR a.icon IS DISTINCT FROM e.icon
         OR a.rarity IS DISTINCT FROM e.rarity THEN 'FAIL' ELSE 'PASS' END AS result
FROM e LEFT JOIN public.achievements a ON a.id=e.id ORDER BY e.id;
ROLLBACK;
'@

$replacements = @{
    '__TABLES__' = $tableValues -join ",`n"
    '__COLUMNS__' = $columnValues -join ",`n"
    '__FUNCTIONS__' = $functionValues -join ",`n"
    '__POLICIES__' = $policyValues -join ",`n"
    '__INDEXES__' = $indexValues -join ",`n"
    '__RULES__' = $ruleValues -join ",`n"
    '__ACHIEVEMENTS__' = $achievementValues -join ",`n"
}
foreach ($key in $replacements.Keys) { $sql = $sql.Replace($key, $replacements[$key]) }
if ($sql -match '__[A-Z]+__' -or -not $sql.StartsWith('BEGIN READ ONLY;') -or
    -not $sql.TrimEnd().EndsWith('ROLLBACK;')) {
    throw 'Generated SQL failed the offline envelope check.'
}

if ($EmitSql) { $sql; return }
if (-not $RunReadOnly) {
    Write-Output "OFFLINE PASS: $($files.Count) files, $definitionCount definitions, $($functions.Count) final functions, $(@($policyValues).Count) policies, $(@($indexValues).Count) indexes, $($ruleMatches.Count) rule seeds."
    Write-Output "Generated $($sql.Length) characters of SQL in memory. No SQL executed."
    return
}
if (-not $env:PGHOST -or -not $env:PGPORT -or -not $env:PGUSER -or
    $env:PGDATABASE -ne 'postgres' -or $env:PGSSLMODE -ne 'verify-full' -or
    -not $env:PGSSLROOTCERT -or -not (Test-Path -LiteralPath $env:PGSSLROOTCERT)) {
    throw 'Set PGHOST, PGPORT, PGUSER, PGDATABASE=postgres, PGSSLMODE=verify-full and PGSSLROOTCERT first.'
}
if (-not (Get-Command psql -ErrorAction SilentlyContinue)) { throw 'psql was not found on PATH.' }
Write-Host 'Read-only audit. Confirm the configured host and user belong to the intended project.'
$sql | & psql -X -n -W -h $env:PGHOST -p $env:PGPORT -U $env:PGUSER -d $env:PGDATABASE -v ON_ERROR_STOP=1
if ($LASTEXITCODE -ne 0) { throw 'Audit stopped. Treat the result as FAIL/PARTIAL; no repair was performed.' }
Write-Host 'Queries completed. Review all output; this is not an automatic migration PASS.'
