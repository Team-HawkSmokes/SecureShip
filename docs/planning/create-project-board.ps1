<#
  Creates the "SecureShip" GitHub Project for Team-HawkSmokes and fills it
  with every task from tasks.csv (owner, due date, priority, status).

  Needs the GitHub CLI, signed in with the "project" scope:
      winget install --id GitHub.cli
      gh auth login
      gh auth refresh -s project

  Run from the repo root:
      powershell -ExecutionPolicy Bypass -File docs\planning\create-project-board.ps1

  Safe to run again: it reuses the existing project and fields, and skips
  tasks that are already on the board.
#>
$ErrorActionPreference = 'Stop'
$Owner = 'Team-HawkSmokes'
$Repo  = 'Team-HawkSmokes/SecureShip'
$Title = 'SecureShip'
$Csv   = Join-Path $PSScriptRoot 'tasks.csv'

# Call gh.exe explicitly: PowerShell names are case-insensitive, so a helper
# named "Gh" would otherwise call itself.
$GhExe = (Get-Command gh -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $GhExe) {
    $GhExe = @("$env:ProgramFiles\GitHub CLI\gh.exe", "$env:LOCALAPPDATA\Programs\GitHub CLI\gh.exe") |
             Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $GhExe) { throw 'GitHub CLI (gh) not found. Run: where.exe gh  and tell Claude the path.' }
Write-Host "Using $GhExe"

function Invoke-GhJson { param([string[]]$GhArgs)
    $out = & $GhExe @GhArgs
    if ($LASTEXITCODE -ne 0) { throw "gh $($GhArgs -join ' ') failed" }
    return ($out | Out-String | ConvertFrom-Json)
}
function Invoke-Gh { param([string[]]$GhArgs)
    & $GhExe @GhArgs | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "gh $($GhArgs -join ' ') failed" }
}

# ---- Project: reuse it if it already exists
$proj = (Invoke-GhJson @('project','list','--owner',$Owner,'--format','json','--limit','100')).projects |
        Where-Object { $_.title -eq $Title -and -not $_.closed } | Select-Object -First 1
if ($proj) { Write-Host "Using existing project #$($proj.number)" }
else {
    Write-Host 'Creating project...'
    $proj = Invoke-GhJson @('project','create','--owner',$Owner,'--title',$Title,'--format','json')
}
$num = [string]$proj.number
# Link the project to the repo (fails harmlessly if it is already linked).
$ErrorActionPreference = 'Continue'
& $GhExe project link $num --owner $Owner --repo $Repo *> $null
$ErrorActionPreference = 'Stop'

# ---- Fields: create only the ones that are missing
function Get-Fields { (Invoke-GhJson @('project','field-list',$num,'--owner',$Owner,'--format','json','--limit','50')).fields }
$fields = Get-Fields
$wanted = @(
    @{ name='Owner';    args=@('--data-type','SINGLE_SELECT','--single-select-options','Dulieka,Dumidu,Suvethi,Navod,Megha,Sandeep,All') },
    @{ name='Priority'; args=@('--data-type','SINGLE_SELECT','--single-select-options','Must,Should,Could') },
    @{ name='Due date'; args=@('--data-type','DATE') },
    @{ name='Task ID';  args=@('--data-type','TEXT') },
    @{ name='Support';  args=@('--data-type','TEXT') }
)
foreach ($w in $wanted) {
    if (-not ($fields | Where-Object { $_.name -eq $w.name })) {
        Write-Host "Adding field $($w.name)"
        Invoke-Gh (@('project','field-create',$num,'--owner',$Owner,'--name',$w.name) + $w.args)
    }
}
$fields = Get-Fields
function Find-Field($name) { $fields | Where-Object { $_.name -eq $name } | Select-Object -First 1 }
function Find-Option($field, $name) { ($field.options | Where-Object { $_.name -eq $name } | Select-Object -First 1).id }
$fStatus = Find-Field 'Status'; $fOwner = Find-Field 'Owner'; $fPri = Find-Field 'Priority'
$fDue = Find-Field 'Due date'; $fId = Find-Field 'Task ID'; $fSup = Find-Field 'Support'
# The built-in Status field has Todo / In Progress / Done.
$statusMap = @{ 'To do'='Todo'; 'In progress'='In Progress'; 'In review'='In Progress'; 'Blocked'='Todo'; 'Done'='Done' }

# ---- Items: skip tasks already on the board (matched by "[ID]" in the title)
$existing = @((Invoke-GhJson @('project','item-list',$num,'--owner',$Owner,'--format','json','--limit','500')).items |
              ForEach-Object { if ($_.title -match '^\[([A-Z]+-\d+)\]') { $Matches[1] } })

$rows = Import-Csv -Path $Csv -Encoding UTF8
$i = 0; $added = 0
foreach ($r in $rows) {
    $i++
    if ($existing -contains $r.ID) { Write-Host ("[{0}/{1}] {2} already on the board, skipped" -f $i, $rows.Count, $r.ID); continue }
    Write-Host ("[{0}/{1}] {2}" -f $i, $rows.Count, $r.ID)
    $body = "**Done when:** $($r.DoneWhen)`n`n**Requirements:** $($r.Requirements)"
    if ($r.DependsOn) { $body += "`n`n**Depends on:** $($r.DependsOn)" }
    $body += "`n`n**Due:** day $($r.DueDay) ($($r.DueDate))"
    $item = Invoke-GhJson @('project','item-create',$num,'--owner',$Owner,'--title',"[$($r.ID)] $($r.Task)",'--body',$body,'--format','json')
    $base = @('project','item-edit','--id',$item.id,'--project-id',$proj.id)
    Invoke-Gh ($base + @('--field-id',$fStatus.id,'--single-select-option-id',(Find-Option $fStatus $statusMap[$r.Status])))
    Invoke-Gh ($base + @('--field-id',$fOwner.id,'--single-select-option-id',(Find-Option $fOwner $r.Owner)))
    Invoke-Gh ($base + @('--field-id',$fPri.id,'--single-select-option-id',(Find-Option $fPri $r.Priority)))
    Invoke-Gh ($base + @('--field-id',$fDue.id,'--date',$r.DueDate))
    Invoke-Gh ($base + @('--field-id',$fId.id,'--text',$r.ID))
    if ($r.Support) { Invoke-Gh ($base + @('--field-id',$fSup.id,'--text',$r.Support)) }
    $added++
}
Write-Host ''
Write-Host "Done: $added tasks added ($($rows.Count) in the file). Open: $($proj.url)"
