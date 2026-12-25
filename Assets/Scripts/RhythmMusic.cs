using UnityEngine;

/// <summary>試作用の仮の音楽。譜面から波形を作るので、譜面を変えればお手本の音も変わる。</summary>
public static class RhythmMusic
{
    public const int Rate = 44100;

    public static float HolePitch(Hole hole) => hole == Hole.Left ? 523.25f : hole == Hole.Right ? 659.25f : 783.99f;

    /// <summary>ドラムとお手本の音。</summary>
    public static float[] CreateBase()
    {
        var song = NewSong();
        int beats = Mathf.RoundToInt(RhythmSession.Length / RhythmSession.Beat);
        for (int beat = 0; beat < beats - 3; beat++) // 最後の小節は1拍目で終わる
        {
            float time = beat * RhythmSession.Beat;
            if (beat % 2 == 0) AddKick(song, time);
            else AddNoise(song, time, 0.12f, 0.16f);
            AddNoise(song, time + RhythmSession.Beat / 2f, 0.03f, 0.07f);
        }

        foreach (var note in RhythmSession.CreateNotes())
            AddTone(song, note.CallTime, HolePitch(note.Hole), 0.18f, 0.35f);

        for (int round = 0; round < RhythmSession.Rounds; round++)
        {
            // お手本の3拍目「ハイ！」
            float time = RhythmSession.CallStart(round) + RhythmSession.Beat * 3f;
            AddTone(song, time, 1046.5f, 0.25f, 0.2f);
            AddTone(song, time, 1318.5f, 0.25f, 0.2f);
        }

        float end = RhythmSession.Length - RhythmSession.Measure;
        foreach (float pitch in new[] { 261.63f, 329.63f, 392f, 523.25f }) AddTone(song, end, pitch, 1.5f, 0.15f);
        return song;
    }

    /// <summary>コンボが続いている間だけ重なる伴奏。</summary>
    public static float[] CreateComboLayer()
    {
        var song = NewSong();
        float[] bass = { 130.81f, 110f, 87.31f, 98f };
        float[] arpeggio = { 1f, 1.5f, 2f, 1.5f };
        int eighths = Mathf.RoundToInt((RhythmSession.Length - RhythmSession.Measure) / RhythmSession.Beat * 2f);
        for (int i = 0; i < eighths; i++)
        {
            float time = i * RhythmSession.Beat / 2f;
            float root = bass[i / 8 % bass.Length];
            if (i % 2 == 0) AddTone(song, time, root, 0.22f, 0.22f);
            AddTone(song, time, root * 2f * arpeggio[i % arpeggio.Length], 0.14f, 0.1f);
        }
        return song;
    }

    public static float[] CreateHit(Hole hole)
    {
        var sound = new float[(int)(Rate * 0.2f)];
        AddTone(sound, 0f, HolePitch(hole), 0.18f, 0.45f);
        AddNoise(sound, 0f, 0.03f, 0.2f);
        return sound;
    }

    static float[] NewSong() => new float[Mathf.RoundToInt(Rate * RhythmSession.Length)];

    static void AddTone(float[] buffer, float time, float pitch, float seconds, float gain)
    {
        int start = Mathf.RoundToInt(time * Rate), count = (int)(seconds * Rate);
        for (int i = 0; i < count && start + i < buffer.Length; i++)
        {
            float phase = 2f * Mathf.PI * pitch * i / Rate;
            float wave = Mathf.Sin(phase) + 0.3f * Mathf.Sin(phase * 2f);
            buffer[start + i] += wave * gain * Fade(i, count);
        }
    }

    static void AddKick(float[] buffer, float time)
    {
        int start = Mathf.RoundToInt(time * Rate), count = (int)(0.16f * Rate);
        float phase = 0f;
        for (int i = 0; i < count && start + i < buffer.Length; i++)
        {
            float fade = Fade(i, count);
            phase += 2f * Mathf.PI * (45f + 110f * fade * fade) / Rate;
            buffer[start + i] += Mathf.Sin(phase) * 0.45f * fade;
        }
    }

    static void AddNoise(float[] buffer, float time, float seconds, float gain)
    {
        var random = new System.Random(1);
        int start = Mathf.RoundToInt(time * Rate), count = (int)(seconds * Rate);
        for (int i = 0; i < count && start + i < buffer.Length; i++)
            buffer[start + i] += ((float)random.NextDouble() * 2f - 1f) * gain * Fade(i, count);
    }

    // 立ち上がり2msでプチノイズを防ぎ、その後なめらかに消える
    static float Fade(int i, int count)
    {
        float remaining = 1f - (float)i / count;
        return Mathf.Min(1f, i / (0.002f * Rate)) * remaining * remaining;
    }
}
