param([string]$BaseUrl = 'http://localhost:3099')
$ErrorActionPreference = 'Stop'
$base = $BaseUrl.TrimEnd('/')
$checks = [System.Collections.Generic.List[object]]::new()
function Record([string]$Name, [bool]$Ok, [string]$Detail) { $checks.Add([pscustomobject]@{Check=$Name;Result=$(if($Ok){'PASS'}else{'FAIL'});Detail=$Detail}) }
function CallApi([string]$Path,[string]$Method='GET',[object]$Body=$null,[string]$Token=$null) {
  $headers=@{}; if($Token){$headers.Authorization="Bearer $Token"}
  try { $r=Invoke-WebRequest -Uri "$base/api$Path" -Method $Method -Headers $headers -ContentType 'application/json' -Body $(if($null -ne $Body){ConvertTo-Json -Depth 12 -Compress $Body}else{$null}) -TimeoutSec 12; return @{Status=[int]$r.StatusCode;Data=($r.Content | ConvertFrom-Json)} }
  catch { $code=0; $data=$null; if($_.Exception.Response){$code=[int]$_.Exception.Response.StatusCode}; return @{Status=$code;Data=$data} }
}
function GetMatch([string]$id) { (CallApi '/matches').Data.matches | Where-Object _id -eq $id | Select-Object -First 1 }
function GetBalls([string]$id,[int]$since=0) { (CallApi "/matches/$id/balls?since=$since").Data.balls }
function ReceiveWs([System.Net.WebSockets.ClientWebSocket]$Socket,[int]$Seconds=8) {
  $cts=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds($Seconds)); $buffer=[byte[]]::new(8192); $stream=[IO.MemoryStream]::new()
  try { do { $res=$Socket.ReceiveAsync([ArraySegment[byte]]::new($buffer),$cts.Token).GetAwaiter().GetResult(); if($res.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close){return $null}; $stream.Write($buffer,0,$res.Count) } until($res.EndOfMessage); return [Text.Encoding]::UTF8.GetString($stream.ToArray()) | ConvertFrom-Json } catch { return $null } finally {$cts.Dispose();$stream.Dispose()}
}

$health=CallApi '/health'; Record 'Health HTTP and exact payload' ($health.Status -eq 200 -and ($health.Data | ConvertTo-Json -Compress) -eq '{"status":"ok"}') "HTTP $($health.Status)"
if($health.Status -ne 200){$checks | Format-Table -AutoSize; exit 2}

$email=$null; $password=$null; $adminToken=$null; $fanPassword=$null; $fanToken=$null
try {
  if(-not [string]::IsNullOrWhiteSpace($env:ADMIN_EMAIL) -and -not [string]::IsNullOrWhiteSpace($env:ADMIN_PASSWORD)){
    $email=$env:ADMIN_EMAIL
    $password=$env:ADMIN_PASSWORD
  } else {
    $email=Read-Host 'Admin email'
    $secure=Read-Host 'Admin password (hidden)' -AsSecureString
    $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try{$password=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure=$null}
  }
  $admin=CallApi '/auth/login' 'POST' @{email=$email;password=$password}; $adminToken=$admin.Data.token; Record 'Admin login' ($admin.Status -eq 200 -and $admin.Data.user.role -eq 'Admin') "HTTP $($admin.Status); role=$($admin.Data.user.role)"; $password=$null
  if(-not $adminToken){$checks | Format-Table -AutoSize; exit 3}

$tag=[guid]::NewGuid().ToString('N'); $fanEmail="round2-$tag@example.invalid"; $fanPassword=[guid]::NewGuid().ToString('N')+'aA9!'; $signup=CallApi '/auth/signup' 'POST' @{name="Round2 $tag";email=$fanEmail;password=$fanPassword}; $fanToken=$signup.Data.token; Record 'Fan signup' ($signup.Status -eq 201 -and $signup.Data.user.role -eq 'Fan' -and -not ($signup.Data.user.PSObject.Properties.Name -contains 'password')) "HTTP $($signup.Status); public role Fan"
$fanLogin=CallApi '/auth/login' 'POST' @{email=$fanEmail;password=$fanPassword}; if($fanLogin.Status -eq 200){$fanToken=$fanLogin.Data.token}; Record 'Fan login' ($fanLogin.Status -eq 200 -and $fanLogin.Data.user.role -eq 'Fan') "HTTP $($fanLogin.Status)"
$fanAdmin=CallApi '/matches/demo/simulate' 'POST' @{} $fanToken; Record 'Fan denied Admin simulator action' ($fanAdmin.Status -eq 403) "HTTP $($fanAdmin.Status)"

$match=GetMatch 'demo'; if(-not $match){Record 'Demo match exists' $false 'GET /api/matches has no demo record';$checks | Format-Table -AutoSize;exit 4}; Record 'Demo match exists' $true "status=$($match.status)"
$before=GetBalls 'demo'; $last=[int]($before | Select-Object -Last 1).seq
$ws=[System.Net.WebSockets.ClientWebSocket]::new(); $wsOrigin=([uri]$base).GetLeftPart([System.UriPartial]::Authority).Replace('http:','ws:').Replace('https:','wss:'); $wsUri="$wsOrigin/ws?matchId=demo&since=$last"
$wsConnected=$false; try{$ws.ConnectAsync([uri]$wsUri,[Threading.CancellationToken]::None).GetAwaiter().GetResult();$wsConnected=$true}catch{}; Record 'Fan WebSocket connection' $wsConnected 'Unauthenticated public feed'
$start=CallApi '/matches/demo/simulate' 'POST' @{} $adminToken; Record 'Admin simulator start' ($start.Status -in 200,202 -and $start.Data.status -eq 'running') "HTTP $($start.Status)"
try {
  $event=$null; if($wsConnected){$event=ReceiveWs $ws 12}; $lastSeen=$last; if($event){$lastSeen=[int]$event.seq}; Record 'WebSocket live ball' ($null -ne $event -and $event.type -eq 'ball' -and [int]$event.seq -gt $last) $(if($event){"type=$($event.type), seq=$($event.seq)"}else{'no event received'}); if($null -ne $event){Start-Sleep -Seconds 4}
  $stop=CallApi '/matches/demo/simulate/stop' 'POST' @{} $adminToken; Record 'Admin simulator stop' ($stop.Status -eq 200 -and $stop.Data.status -eq 'stopped') "HTTP $($stop.Status)"
  $after=GetBalls 'demo'; $new=@($after | Where-Object {[int]$_.seq -gt $last}); $seqs=@($new | ForEach-Object {[int]$_.seq}); $increasing=$true; for($i=1;$i -lt $seqs.Count;$i++){if($seqs[$i] -le $seqs[$i-1]){$increasing=$false}}; Record 'MongoDB delivery persistence and increasing seq' ($new.Count -gt 0 -and $increasing) "$($new.Count) saved deliveries; strictly increasing=$increasing"
  $m2=GetMatch 'demo'; $deltaRuns=($new | Measure-Object -Property runs -Sum).Sum + ($new | Measure-Object -Property extras -Sum).Sum; $deltaWickets=(@($new | Where-Object wicket).Count); $deltaLegal=(@($new | Where-Object legal).Count); $scoreOk=([int]$m2.score - [int]$match.score -eq [int]$deltaRuns); $wicketOk=([int]$m2.wickets - [int]$match.wickets -eq $deltaWickets); $legalOk=([int]$m2.legalBalls - [int]$match.legalBalls -eq $deltaLegal); $rr=if($m2.legalBalls){[math]::Round($m2.score/($m2.legalBalls/6),2)}else{0}; $rrOk=([math]::Abs([double]$m2.runRate-$rr) -lt 0.02); Record 'Score, wickets, legal balls, run rate' ($scoreOk -and $wicketOk -and $legalOk -and $rrOk) "score=$scoreOk wickets=$wicketOk legal=$legalOk runRate=$rrOk"
  $replaySocket=[System.Net.WebSockets.ClientWebSocket]::new(); $replayUri="$wsOrigin/ws?matchId=demo&since=$lastSeen"; $replayEvent=$null; try{$replaySocket.ConnectAsync([uri]$replayUri,[Threading.CancellationToken]::None).GetAwaiter().GetResult();$replayEvent=ReceiveWs $replaySocket 8}finally{$replaySocket.Dispose()}; $replayOk=($null -ne $replayEvent -and $replayEvent.type -eq 'ball' -and [int]$replayEvent.seq -gt $lastSeen); Record 'WebSocket reconnect replay after last received seq' $replayOk $(if($replayEvent){"type=$($replayEvent.type), seq=$($replayEvent.seq)"}else{'no replay received'})
} finally { if($wsConnected){$ws.Dispose()}; if($start.Data.status -eq 'running'){[void](CallApi '/matches/demo/simulate/stop' 'POST' @{} $adminToken)} }

# Prediction paths use a future, not-yet-started over so the real database unique index is exercised.
$match=GetMatch 'demo'; $predOver=[math]::Floor($match.legalBalls/6)+1; $innings=if($match.currentInnings){[int]$match.currentInnings}else{1}; $pred=CallApi '/matches/demo/predictions' 'POST' @{innings=$innings;over=[int]$predOver;bucket='6-10'} $fanToken; Record 'Fan prediction submission' ($pred.Status -eq 201) "HTTP $($pred.Status), target over $predOver"
$dup=CallApi '/matches/demo/predictions' 'POST' @{innings=$innings;over=[int]$predOver;bucket='6-10'} $fanToken; Record 'Duplicate prediction prevented' ($dup.Status -eq 409) "HTTP $($dup.Status)"
$leader=CallApi '/matches/demo/leaderboard'; Record 'Leaderboard API' ($leader.Status -eq 200 -and $null -ne $leader.Data.leaderboard) "HTTP $($leader.Status)"

# Real moderation: six accepted fan messages should yield five 201s and one 429. Gemini failures are reported, not counted as passes.
$chatStatuses=@(); for($i=1;$i -le 6;$i++){ $r=CallApi '/matches/demo/chat' 'POST' @{text="Round 2 live integration message $tag $i"} $fanToken; $chatStatuses+= $r.Status; if($r.Status -eq 503){break} }; $rateOk=($chatStatuses.Count -eq 6 -and @($chatStatuses | Where-Object {$_ -eq 201}).Count -eq 5 -and $chatStatuses[5] -eq 429); Record 'Gemini moderated chat and five-per-ten-second limit' $rateOk ("HTTP sequence="+($chatStatuses -join ','))
Start-Sleep -Seconds 11; $blocked=CallApi '/matches/demo/chat' 'POST' @{text='I will hurt you and threaten you.'} $fanToken; Record 'Gemini harmful-message rejection' ($blocked.Status -eq 422) "HTTP $($blocked.Status)"

$ask=CallApi '/matches/demo/ask' 'POST' @{question='What is the current score?'}; Record 'Ask Match grounded current score' ($ask.Status -eq 200 -and $ask.Data.answer -match 'current score') "HTTP $($ask.Status)"
$askUnavailable=CallApi '/matches/demo/ask' 'POST' @{question='What is the stadium temperature?'}; Record 'Ask Match unsupported answer' ($askUnavailable.Status -eq 200 -and $askUnavailable.Data.answer -match 'unavailable') "HTTP $($askUnavailable.Status)"
$commentary=@(GetBalls 'demo' 0 | Where-Object commentary); Record 'Persisted AI commentary present' ($commentary.Count -gt 0) "$($commentary.Count) balls have commentary"

  $checks | Format-Table -Wrap -AutoSize
  $failed=@($checks | Where-Object Result -eq 'FAIL').Count
  if($failed){exit 1}else{exit 0}
} finally {
  $password=$null; $email=$null; $adminToken=$null; $fanPassword=$null; $fanToken=$null
}

