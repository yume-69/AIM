using System.Collections.Generic;
using UnityEngine;

public enum GameMode { Gridshot, Flick, Tracking, Rhythm }

public class Target
{
    public Vector3 Position;
    public Vector3 Velocity;
    public float Radius;
    public float Age;
    public int Cell = -1;
}

/// <summary>1プレイ分のルールと成績。描画や入力には依存しない。視点は原点にある前提。</summary>
public class AimSession
{
    // ---- 難易度調整用の値 ----
    public const float Duration = 60f;
    const float Distance = 10f;       // 的までの距離
    const int HitScore = 100;
    const int MissPenalty = 50;

    const int GridSize = 5;           // Gridshot: 5x5マス
    const int GridTargets = 3;        // 同時に出る数
    const float GridSpacing = 1.2f;
    const float GridRadius = 0.42f;

    const float FlickRadius = 0.25f;
    const float FlickLifetime = 1.5f; // この秒数で消える
    const float FlickMinJump = 2f;    // 前の的から最低限離す距離
    const float FlickRangeX = 6f;
    const float FlickRangeY = 2.5f;

    const float TrackRadius = 0.5f;
    const float TrackSpeed = 4f;
    const float TrackRangeX = 5f;
    const float TrackRangeY = 2f;
    const float TrackScorePerSecond = 1000f;

    public readonly GameMode Mode;
    public readonly List<Target> Targets = new List<Target>();
    public float TimeLeft { get; private set; } = Duration;
    public int Score { get; private set; }
    public int Hits { get; private set; }
    public int Shots { get; private set; }
    public int Expired { get; private set; }
    public bool OnTarget { get; private set; }
    public bool Finished => TimeLeft <= 0f;

    /// <summary>クリック系は命中率、Trackingは的を捉えていた時間の割合 (0-1)。</summary>
    public float Accuracy
    {
        get
        {
            if (Mode != GameMode.Tracking) return Shots == 0 ? 0f : (float)Hits / Shots;
            float elapsed = Duration - TimeLeft;
            return elapsed <= 0f ? 0f : onTargetTime / elapsed;
        }
    }

    /// <summary>Gridshotは撃破間隔、Flickは出現から命中までの平均 (ミリ秒)。</summary>
    public float AverageMs => Hits == 0 ? 0f : hitTimeSum / Hits * 1000f;

    readonly System.Random random;
    float hitTimeSum;
    float sinceLastHit;
    float onTargetTime;
    float nextTurn;

    public AimSession(GameMode mode, System.Random random)
    {
        Mode = mode;
        this.random = random;
        int count = mode == GameMode.Gridshot ? GridTargets : 1;
        for (int i = 0; i < count; i++)
        {
            var target = new Target();
            Place(target);
            Targets.Add(target);
        }
    }

    public void Tick(float deltaTime, Vector3 aim)
    {
        if (Finished) return;
        float dt = Mathf.Min(deltaTime, TimeLeft);
        TimeLeft -= dt;
        sinceLastHit += dt;

        foreach (var target in Targets) target.Age += dt;

        if (Mode == GameMode.Flick && Targets[0].Age >= FlickLifetime)
        {
            Expired++;
            Place(Targets[0]);
        }
        else if (Mode == GameMode.Tracking)
        {
            Move(Targets[0], dt);
            OnTarget = IsAimedAt(Targets[0], aim);
            if (OnTarget) onTargetTime += dt;
            Score = Mathf.RoundToInt(onTargetTime * TrackScorePerSecond);
        }
    }

    /// <summary>1発撃つ。命中したらtrue。</summary>
    public bool Shoot(Vector3 aim)
    {
        if (Finished || Mode == GameMode.Tracking) return false;
        Shots++;

        foreach (var target in Targets)
        {
            if (!IsAimedAt(target, aim)) continue;
            Hits++;
            Score += HitScore;
            if (Mode == GameMode.Flick)
            {
                // 速く当てるほど最大+100点
                Score += Mathf.RoundToInt(HitScore * (1f - target.Age / FlickLifetime));
                hitTimeSum += target.Age;
            }
            else
            {
                hitTimeSum += sinceLastHit;
            }
            sinceLastHit = 0f;
            Place(target);
            return true;
        }

        Score = Mathf.Max(0, Score - MissPenalty);
        return false;
    }

    /// <summary>原点からaim方向(単位ベクトル)への直線が球に当たるか。</summary>
    public static bool IsAimedAt(Target target, Vector3 aim)
    {
        float along = Vector3.Dot(target.Position, aim);
        if (along <= 0f) return false;
        return (target.Position - aim * along).sqrMagnitude <= target.Radius * target.Radius;
    }

    void Place(Target target)
    {
        target.Age = 0f;
        switch (Mode)
        {
            case GameMode.Gridshot:
                // 使用中のマス(撃った直後の自分のマスも含む)を避ける
                int cell;
                do cell = random.Next(GridSize * GridSize);
                while (target.Cell == cell || Targets.Exists(t => t.Cell == cell));
                target.Cell = cell;
                target.Radius = GridRadius;
                float half = (GridSize - 1) / 2f;
                target.Position = new Vector3(
                    (cell % GridSize - half) * GridSpacing,
                    (cell / GridSize - half) * GridSpacing,
                    Distance);
                break;

            case GameMode.Flick:
                target.Radius = FlickRadius;
                Vector3 previous = target.Position;
                do target.Position = new Vector3(
                    Range(-FlickRangeX, FlickRangeX), Range(-FlickRangeY, FlickRangeY), Distance);
                while ((target.Position - previous).magnitude < FlickMinJump);
                break;

            case GameMode.Tracking:
                target.Radius = TrackRadius;
                target.Position = new Vector3(0f, 0f, Distance);
                break;
        }
    }

    void Move(Target target, float dt)
    {
        nextTurn -= dt;
        if (nextTurn <= 0f)
        {
            nextTurn = Range(0.4f, 1.2f);
            float angle = Range(0f, Mathf.PI * 2f);
            // 縦の動きは控えめにする
            target.Velocity = new Vector3(Mathf.Cos(angle), Mathf.Sin(angle) * 0.5f, 0f) * TrackSpeed;
        }

        Vector3 p = target.Position + target.Velocity * dt;
        Vector3 v = target.Velocity;
        if (Mathf.Abs(p.x) > TrackRangeX) { p.x = Mathf.Clamp(p.x, -TrackRangeX, TrackRangeX); v.x = -v.x; }
        if (Mathf.Abs(p.y) > TrackRangeY) { p.y = Mathf.Clamp(p.y, -TrackRangeY, TrackRangeY); v.y = -v.y; }
        target.Position = p;
        target.Velocity = v;
    }

    float Range(float min, float max) => min + (float)random.NextDouble() * (max - min);
}
