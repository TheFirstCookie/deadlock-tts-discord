param([switch]$ListVoices)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$voices = @($synth.GetInstalledVoices() | Where-Object Enabled | ForEach-Object {
    @{ name = $_.VoiceInfo.Name; culture = $_.VoiceInfo.Culture.Name }
})
if ($ListVoices) {
    ConvertTo-Json -InputObject $voices -Compress
    $synth.Dispose()
    exit
}
$defaultVoice = $synth.Voice.Name
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Stereo)
try {
    [Console]::WriteLine((ConvertTo-Json -InputObject @{ voices = $voices } -Compress))
    while ($null -ne ($line = [Console]::ReadLine())) {
        $request = $null
        $stream = $null
        try {
            $request = ConvertFrom-Json -InputObject $line
            $voice = if ($request.voice) { $request.voice } else { $defaultVoice }
            $synth.SelectVoice($voice)
            $synth.Rate = [int]$request.rate
            $synth.Volume = [int]$request.volume
            $stream = [System.IO.MemoryStream]::new()
            $synth.SetOutputToAudioStream($stream, $format)
            $synth.Speak([string]$request.text)
            $synth.SetOutputToNull()
            $response = @{ id = $request.id; audio = [Convert]::ToBase64String($stream.ToArray()) }
        } catch {
            $response = @{ id = $request.id; error = $_.Exception.Message }
        } finally {
            if ($stream) { $stream.Dispose() }
        }
        [Console]::WriteLine((ConvertTo-Json -InputObject $response -Compress))
    }
} finally {
    $synth.Dispose()
}
