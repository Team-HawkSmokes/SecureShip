<#
  Creates the "SecureShip" GitHub Project for Team-HawkSmokes and fills it
  with every task from tasks.csv (owner, due date, priority, status).

  Needs the GitHub CLI, signed in with the "project" scope:
      winget install --id GitHub.cli
      gh auth login
      gh auth refresh -s project

  Run from the repo root:
      powershell -ExecutionPolicy Bypass -File docs\planning\create-project-board.ps1

  Run it once. Running it again creates a second, separate project.
#>
$ErrorActionPreference = 'Stop'
$Owner = 'Team-HawkSmokes'
$Repo  = 'Team-HawkSmokes/SecureShip'
$Csv   = Join-Path $PSScriptRoot 'tasks.csv'

function Gh-Json { param([string[]]$GhArgs)
    $out = & gh @GhArgs
    if ($LASTEXITCODE -ne 0) { throw "gh $($GhArgs -join ' ') failed" }
    return ($out | Out-String | ConvertFrom-Json)
}
function Gh { param([string[]]$GhArgs)
    & gh @GhArgs | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "gh $($GhArgs -join ' ') failed" }
}

Write-Host 'Creating project...'
$proj = Gh-Json @('project','create','--owner',$Owner,'--title','SecureShip','--format','json')
$num = [string]$proj.number
Gh @('project','link',$num,'--owner',$Owner,'--repo',$Repo)

Write-Host 'Adding fields...'
Gh @('project','field-create',$num,'--owner',$Owner,'--name','Owner','--data-type','SINGLE_SELECT','--single-select-options','Dulieka,Dumidu,Suvethi,Navod,Megha,Sandeep,All')
Gh @('project','field-create',$num,'--owner',$Owner,'--name','Priority','--data-type','SINGLE_SELECT','--single-select-options','Must,Should,Could')
Gh @('project','field-create',$num,'--owner',$Owner,'--name','Due date','--data-type','DATE')
Gh @('project','field-create',$num,'--owner',$Owner,'--name','Task ID','--data-type','TEXT')
Gh @('project','field-create',$num,'--owner',$Owner,'--name','Support','--data-type','TEXT')

$fields = (Gh-Json @('project','field-list',$num,'--owner',$Owner,'--format','json','--limit','50')).fields
function Field($name) { $fields | Where-Object { $_.name -eq $name } | Select-Object -First 1 }
function Opt($field, $name) { ($field.options | Where-Object { $_.name -eq $name } | Select-Object -First 1).id }
$fStatus = Field 'Status'; $fOwner = Field 'Owner'; $fPri = Field 'Priority'
$fDue = Field 'Due date'; $fId = Field 'Task ID'; $fSup = Field 'Support'
# The built-in Status field has Todo / In Progress / Done.
$statusMap = @{ 'To do'='Todo'; 'In progress'='In Progress'; 'In review'='In Progress'; 'Blocked'='Todo'; 'Done'='Done' }

$rows = Import-Csv -Path $Csv -Encoding UTF8
$i = 0
foreach ($r in $rows) {
    $i++
    Write-Host ("[{0}/{1}] {2}" -f $i, $rows.Count, $r.ID)
    $body = "**Done when:** $($r.DoneWhen)`n`n**Requirements:** $($r.Requirements)"
    if ($r.DependsOn) { $body += "`n`n**Depends on:** $($r.DependsOn)" }
    $body += "`n`n**Due:** day $($r.DueDay) ($($r.DueDate))"
    $item = Gh-Json @('project','item-create',$num,'--owner',$Owner,'--title',"[$($r.ID)] $($r.Task)",'--body',$body,'--format','json')
    $base = @('project','item-edit','--id',$item.id,'--project-id',$proj.id)
    Gh ($base + @('--field-id',$fStatus.id,'--single-select-option-id',(Opt $fStatus $statusMap[$r.Status])))
    Gh ($base + @('--field-id',$fOwner.id,'--single-select-option-id',(Opt $fOwner $r.Owner)))
    Gh ($base + @('--field-id',$fPri.id,'--single-select-option-id',(Opt $fPri $r.Priority)))
    Gh ($base + @('--field-id',$fDue.id,'--date',$r.DueDate))
    Gh ($base + @('--field-id',$fId.id,'--text',$r.ID))
    if ($r.Support) { Gh ($base + @('--field-id',$fSup.id,'--text',$r.Support)) }
}
Write-Host ''
Write-Host "Done: $($rows.Count) tasks added. Open: $($proj.url)"
