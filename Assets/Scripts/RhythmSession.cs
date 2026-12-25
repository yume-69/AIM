using System.Collections.Generic;
using UnityEngine;

public enum Hole { Left, Right, Up }
public enum Judge { None, Perfect, Good, AimMiss, Overlooked, Early, Late }
public enum RhythmPhase { Intro, Call, Response, Outro }

public class Note
{
    public int Round;
    public Hole Hole;
    public float CallTime; // お手本で鳴る時刻
    public float Time;     // プレイヤーが撃つ時刻
    public Judge Judge;
    public bool IsHit => Judge == Judge.Perfect || Judge == Judge.Good;
}

/// <summary>「お手本→まねっこ」1ステージ分の譜面・判定・成績。時刻は曲の先頭からの秒数。</summary>
public class RhythmSession
{
    // ---- 調整用の値 ----
    public const float Bpm = 120f;
    public const float PerfectWindow = 0.05f;
    public const float GoodWindow = 0.12f; // 音符の最小間隔の半分より短くすること
    public const int ComboStep = 10;       // この数ごとにカットイン
    public const int GuideRounds = 2;      // 最初の数回は、まねっこ中も場所を表示する
    public const float HoleRadius = 0.7f;
    const int PerfectScore = 100;
    const int GoodScore = 50;
    const int StrayPenalty = 50;

    /// <summary>譜面。1行が1回分で「場所+拍」を並べる (L=左 R=右 U=上)。拍は0以上3未満、3拍目は「ハイ！」。</summary>
    static readonly string[] Chart =
    {
        "L0 R1 U2",
        "R0 L1 U2",
        "L0 R1 R1.5 U2.5",
        "U0 L1.5 R2.5",
        "R0 R0.5 L1.5 U2.5",
        "L0 U1 U1.5 R2.5",
        "L0 L0.5 R1.5 R2",
    };

    public const float Beat = 60f / Bpm;
    public const float Measure = Beat * 4f;
    public static int Rounds => Chart.Length;
    /// <summary>前奏1小節 + (お手本1小節 + まねっこ1小節) x 回数 + 後奏1小節</summary>
    public static float Length => Measure * (Rounds * 2 + 2);

    public readonly List<Note> Notes = CreateNotes();
    public float Time { get; private set; }
    public int Score { get; private set; }
    public int Combo { get; private set; }
    public int MaxCombo { get; private set; }
    public int Strays { get; private set; } // 拍と関係なく撃った数
    public Judge LastJudge { get; private set; }
    public float LastJudgeTime { get; private set; } = float.NegativeInfinity;
    public bool Finished => Time >= Length;

    int timedShots;
    float timingErrorSum;

    public static List<Note> CreateNotes()
    {
        var notes = new List<Note>();
        for (int round = 0; round < Chart.Length; round++)
        {
            foreach (string token in Chart[round].Split(' '))
            {
                float beat = float.Parse(token.Substring(1), System.Globalization.CultureInfo.InvariantCulture);
                float callTime = CallStart(round) + beat * Beat;
                notes.Add(new Note
                {
                    Round = round,
                    Hole = token[0] == 'L' ? Hole.Left : token[0] == 'R' ? Hole.Right : Hole.Up,
                    CallTime = callTime,
                    Time = callTime + Measure,
                });
            }
        }
        return notes;
    }

    public static float CallStart(int round) => Measure * (1 + round * 2);

    public static Vector3 HolePosition(Hole hole)
    {
        switch (hole)
        {
            case Hole.Left: return new Vector3(-2.5f, -0.7f, 10f);
            case Hole.Right: return new Vector3(2.5f, -0.7f, 10f);
            default: return new Vector3(0f, 1.6f, 10f);
        }
    }

    public int Round => Mathf.Clamp(Mathf.FloorToInt((Time - Measure) / (Measure * 2f)), 0, Rounds - 1);

    public RhythmPhase Phase
    {
        get
        {
            int measure = Mathf.FloorToInt(Time / Measure);
            if (measure < 1) return RhythmPhase.Intro;
            if (measure > Rounds * 2) return RhythmPhase.Outro;
            return measure % 2 == 1 ? RhythmPhase.Call : RhythmPhase.Response;
        }
    }

    /// <summary>小節内の拍 (0以上4未満)。</summary>
    public float BeatInMeasure => Mathf.Repeat(Time, Measure) / Beat;

    /// <summary>プラスなら遅い、マイナスなら早い (秒)。</summary>
    public float AverageTimingError => timedShots == 0 ? 0f : timingErrorSum / timedShots;

    /// <summary>平均のズレを補正に使えるか。大きく遅れていると次の音符と取り違えるため、半分以上を捉えた場合に限る。</summary>
    public bool TimingErrorReliable => timedShots * 2 >= Notes.Count;

    /// <summary>満点に対する割合 (0-1)。</summary>
    public float ScoreRate => (float)Score / (Notes.Count * PerfectScore);

    public int Count(Judge judge) => Notes.FindAll(n => n.Judge == judge).Count;

    public bool RoundCleared(int round) => Notes.TrueForAll(n => n.Round != round || n.IsHit);

    /// <summary>時刻を進め、撃たれないまま過ぎた音符をミスにする。</summary>
    public void Tick(float time)
    {
        Time = time;
        foreach (var note in Notes)
            if (note.Judge == Judge.None && time > note.Time + GoodWindow)
            {
                note.Judge = Judge.Overlooked;
                Miss(Judge.Overlooked);
            }
    }

    /// <summary>1発撃つ。音符を撃った場合はその音符、それ以外はnullを返す。</summary>
    public Note Shoot(float time, Vector3 aim)
    {
        Note nearest = null;
        foreach (var note in Notes)
            if (nearest == null || Mathf.Abs(time - note.Time) < Mathf.Abs(time - nearest.Time)) nearest = note;

        float error = time - nearest.Time;
        if (nearest.Judge == Judge.None && Mathf.Abs(error) <= GoodWindow)
        {
            timedShots++;
            timingErrorSum += error;
            if (!IsAimedAt(nearest.Hole, aim))
            {
                nearest.Judge = Judge.AimMiss;
                Miss(Judge.AimMiss);
                return nearest;
            }

            bool perfect = Mathf.Abs(error) <= PerfectWindow;
            nearest.Judge = perfect ? Judge.Perfect : Judge.Good;
            Score += perfect ? PerfectScore : GoodScore;
            Combo++;
            MaxCombo = Mathf.Max(MaxCombo, Combo);
            Show(nearest.Judge);
            return nearest;
        }

        // お手本中などの空撃ちは見逃し、まねっこ中だけ減点する
        float start = CallStart(nearest.Round) + Measure;
        if (time >= start - GoodWindow && time < start + Measure)
        {
            Strays++;
            Score = Mathf.Max(0, Score - StrayPenalty);
            Miss(error < 0f ? Judge.Early : Judge.Late);
        }
        return null;
    }

    public static bool IsAimedAt(Hole hole, Vector3 aim)
    {
        return AimSession.IsAimedAt(new Target { Position = HolePosition(hole), Radius = HoleRadius }, aim);
    }

    void Miss(Judge judge)
    {
        Combo = 0;
        Show(judge);
    }

    void Show(Judge judge)
    {
        LastJudge = judge;
        LastJudgeTime = Time;
    }
}
