// node scripts/load.mjs --port N [--sec 12]   量一个测试实例整组进程的 CPU（单核百分比）、内存和 GPU 引擎占用
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const a = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d }
const pid = +fs.readFileSync(new URL(`../.profiles/p${a('port', '19500')}/pid`, import.meta.url), 'utf8'), sec = +a('sec', 12)
const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
$root=${pid}; $all=Get-CimInstance Win32_Process -Filter "Name='electron.exe'"; $ids=@($root)+@($all|?{$_.ParentProcessId -eq $root}|%{[int]$_.ProcessId})
$ty=@{}; $all|%{ $ty[[int]$_.ProcessId]= if($_.CommandLine -match '--type=([\\w-]+)'){$Matches[1]}else{'main'} }
function S { $h=@{}; Get-Process -Id $ids -EA SilentlyContinue|%{$h[$_.Id]=$_.TotalProcessorTime.TotalMilliseconds}; $h }
$t=[Diagnostics.Stopwatch]::StartNew(); $x=S
$g=Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -SampleInterval ${sec} -MaxSamples 1 -EA SilentlyContinue
$y=S; $el=$t.Elapsed.TotalMilliseconds; $sum=0
foreach($i in $y.Keys){ if($x.ContainsKey($i)){ $c=($y[$i]-$x[$i])/$el*100; $sum+=$c; $p=Get-Process -Id $i -EA SilentlyContinue; if($p){ '{0,-16} CPU {1,6:N2}%  内存 {2,5:N0} MB  优先级 {3}' -f $ty[$i],$c,($p.WorkingSet64/1MB),$p.PriorityClass } } }
$gpu=($g.CounterSamples|?{ $n=$_.InstanceName; $ids|?{ $n -like "pid_$($_)_*" } }|Measure-Object CookedValue -Sum).Sum
'合计 CPU {0:N2}% 单核，GPU {1:N2}%' -f $sum,$gpu`
console.log(execFileSync('pwsh', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }))
