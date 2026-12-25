using UnityEngine;

/// <summary>Rhythmモードの進行・表示。共通部分はAimGame.csにある。</summary>
public partial class AimGame
{
    const float PopSeconds = 0.22f;     // お手本で顔を出している時間
    const float HitSeconds = 0.3f;
    const float CutInSeconds = 1.2f;
    const float MinOffset = -100f, MaxOffset = 300f;

    RhythmSession rhythm;
    CharacterArt art;
    AudioSource music, comboMusic;
    AudioClip[] rhythmHitSounds;
    SpriteRenderer[] holeViews, characterViews;
    float songTime;        // 再生中の曲の位置 (秒)
    bool musicStarted;
    float audioOffset;     // 音が耳に届くまでの遅れの補正 (ミリ秒)
    bool offsetApplied;
    float[] hitTimes;      // 場所ごとの最後に命中した時刻
    float cutInTime;
    int cutInCombo;

    void StartRhythm()
    {
        if (music == null) BuildRhythmStage();
        rhythm = new RhythmSession();
        StopMusic();
        songTime = 0f;
        hitTimes = new[] { float.NegativeInfinity, float.NegativeInfinity, float.NegativeInfinity };
        cutInTime = float.NegativeInfinity;
        offsetApplied = false;
    }

    void BuildRhythmStage()
    {
        music = CreateMusic("Rhythm Base", RhythmMusic.CreateBase());
        comboMusic = CreateMusic("Rhythm Combo", RhythmMusic.CreateComboLayer());

        rhythmHitSounds = new AudioClip[3];
        holeViews = new SpriteRenderer[3];
        characterViews = new SpriteRenderer[3];
        var disc = CreateDisc();
        for (int i = 0; i < 3; i++)
        {
            rhythmHitSounds[i] = ToClip("Rhythm Hit", RhythmMusic.CreateHit((Hole)i));
            holeViews[i] = CreateSprite("Hole", RhythmSession.HolePosition((Hole)i), 0);
            holeViews[i].sprite = disc;
            characterViews[i] = CreateSprite("Character", RhythmSession.HolePosition((Hole)i), 1);
        }
    }

    AudioSource CreateMusic(string name, float[] samples)
    {
        var source = gameObject.AddComponent<AudioSource>();
        source.playOnAwake = false;
        source.clip = ToClip(name, samples);
        return source;
    }

    static AudioClip ToClip(string name, float[] samples)
    {
        var clip = AudioClip.Create(name, samples.Length, 1, RhythmMusic.Rate, false);
        clip.SetData(samples, 0);
        return clip;
    }

    static SpriteRenderer CreateSprite(string name, Vector3 position, int order)
    {
        var view = new GameObject(name).AddComponent<SpriteRenderer>();
        view.transform.position = position;
        view.sortingOrder = order;
        return view;
    }

    static Sprite CreateDisc()
    {
        const int size = 128;
        var pixels = new Color[size * size];
        for (int i = 0; i < pixels.Length; i++)
        {
            float x = i % size + 0.5f - size / 2f, y = i / size + 0.5f - size / 2f;
            float r = Mathf.Sqrt(x * x + y * y);
            pixels[i] = new Color(1f, 1f, 1f, Mathf.Clamp01(size / 2f - r));
        }
        var texture = new Texture2D(size, size);
        texture.SetPixels(pixels);
        texture.Apply();
        return Sprite.Create(texture, new Rect(0f, 0f, size, size), new Vector2(0.5f, 0.5f), size);
    }

    // ---------------- 曲の再生 ----------------

    void PlayMusic()
    {
        if (musicStarted)
        {
            music.UnPause();
            comboMusic.UnPause();
            return;
        }
        // 2つの音源をずれなく同時に始める
        const float delay = 0.1f;
        double start = AudioSettings.dspTime + delay;
        music.PlayScheduled(start);
        comboMusic.PlayScheduled(start);
        songTime = -delay;
        musicStarted = true;
    }

    void PauseMusic()
    {
        if (!musicStarted) return;
        if (songTime <= 0f) { StopMusic(); return; } // 鳴り始める前なら最初からやり直す
        music.Pause();
        comboMusic.Pause();
    }

    void StopMusic()
    {
        musicStarted = false;
        if (music == null) return;
        music.Stop();
        comboMusic.Stop();
    }

    void AdvanceSongTime()
    {
        songTime += Time.unscaledDeltaTime;
        if (!music.isPlaying || music.timeSamples == 0) return;
        // 再生位置は飛び飛びに更新されるため、少しずつ寄せて滑らかにする
        float error = (float)music.timeSamples / RhythmMusic.Rate - songTime;
        songTime += Mathf.Abs(error) > 0.05f ? error : error * Mathf.Min(1f, Time.unscaledDeltaTime * 5f);
    }

    // ---------------- 進行 ----------------

    void UpdateRhythm(Vector3 aim)
    {
        AdvanceSongTime();
        music.volume = volume;
        comboMusic.volume = rhythm.Combo >= RhythmSession.ComboStep ? volume : 0f;

        float time = songTime - audioOffset / 1000f; // いま耳に聞こえている位置
        rhythm.Tick(time);
        if (Input.GetMouseButtonDown(0))
        {
            var note = rhythm.Shoot(time, aim);
            if (note != null && note.IsHit)
            {
                audioSource.PlayOneShot(rhythmHitSounds[(int)note.Hole], volume);
                hitTimes[(int)note.Hole] = time;
                if (rhythm.Combo % RhythmSession.ComboStep == 0)
                {
                    cutInTime = time;
                    cutInCombo = rhythm.Combo;
                }
            }
            else
            {
                audioSource.PlayOneShot(missSound, volume);
            }
        }

        if (rhythm.Finished)
        {
            StopMusic();
            Finish();
        }
    }

    void UpdateRhythmViews()
    {
        if (holeViews == null) return;
        bool visible = rhythm != null && state != State.Result;
        for (int i = 0; i < 3; i++)
        {
            holeViews[i].gameObject.SetActive(visible);
            characterViews[i].gameObject.SetActive(visible);
            if (visible) UpdateHole(i);
        }
    }

    void UpdateHole(int index)
    {
        float time = rhythm.Time;
        float diameter = RhythmSession.HoleRadius * 2f;
        holeViews[index].transform.localScale = Vector3.one * diameter;
        holeViews[index].color = rhythm.Phase == RhythmPhase.Response
            ? new Color(0.1f, 0.45f, 0.55f) : new Color(0.12f, 0.13f, 0.18f);

        string pose = null;
        float age = 0f, alpha = 1f;
        if (time - hitTimes[index] < HitSeconds)
        {
            pose = CharacterArt.TargetHit;
            age = time - hitTimes[index];
        }
        else if (rhythm.Phase == RhythmPhase.Call)
        {
            foreach (var note in rhythm.Notes)
            {
                float elapsed = time - note.CallTime;
                if ((int)note.Hole != index || elapsed < 0f || elapsed >= PopSeconds) continue;
                pose = CharacterArt.TargetCall;
                age = elapsed;
            }
        }
        else if (rhythm.Phase == RhythmPhase.Response)
        {
            if (rhythm.BeatInMeasure >= 3f && rhythm.RoundCleared(rhythm.Round))
            {
                pose = CharacterArt.TargetPose; // 全部成功したら決めポーズ
                age = (rhythm.BeatInMeasure - 3f) * RhythmSession.Beat;
            }
            else if (rhythm.Round < RhythmSession.GuideRounds)
            {
                var next = rhythm.Notes.Find(n => n.Round == rhythm.Round && n.Judge == Judge.None);
                if (next != null && (int)next.Hole == index)
                {
                    pose = CharacterArt.TargetNormal;
                    age = 1f;
                    alpha = 0.45f;
                }
            }
        }

        var view = characterViews[index];
        view.enabled = pose != null;
        if (pose == null) return;
        view.sprite = art.Sprite(pose);
        view.color = new Color(1f, 1f, 1f, alpha);
        // 飛び出した直後に縦へ伸び、すぐ元に戻る
        float stretch = 0.35f * Mathf.Exp(-age * 14f) * Mathf.Cos(age * 40f);
        view.transform.localScale = new Vector3(1f - stretch, 1f + stretch, 1f) * diameter;
    }

    // ---------------- UI ----------------

    void DrawRhythmHud(float width)
    {
        float center = width / 2f;
        GUI.Label(new Rect(center - 350f, 15f, 200f, 40f), "SCORE " + rhythm.Score, heading);
        GUI.Label(new Rect(center + 150f, 15f, 200f, 40f), rhythm.Combo + " COMBO", heading);

        var phase = rhythm.Phase;
        float beat = rhythm.BeatInMeasure;
        if (state == State.Playing)
        {
            string text = "";
            if (phase == RhythmPhase.Intro) text = "お手本をよく見て…";
            else if (phase == RhythmPhase.Call) text = beat >= 3f ? "ハイ！" : "お手本";
            else if (phase == RhythmPhase.Response) text = "まねっこ！";
            GUI.Label(new Rect(center - 200f, 60f, 400f, 50f), text, heading);
        }

        if (rhythm.Time - rhythm.LastJudgeTime < 0.45f)
            GUI.Label(new Rect(center - 200f, 480f, 400f, 50f), JudgeText(rhythm.LastJudge), heading);

        // ナビ役は拍に合わせて跳ねる
        float bounce = 12f * Mathf.Exp(-(beat % 1f) * 5f);
        string navi = phase == RhythmPhase.Call ? CharacterArt.NaviCall : CharacterArt.NaviNormal;
        DrawCharacter(navi, new Rect(20f, 490f - bounce, 220f, 220f));

        float cutIn = (rhythm.Time - cutInTime) / CutInSeconds;
        if (cutIn >= 0f && cutIn < 1f)
        {
            // 右端から入って、最後に戻る
            float slide = 1f - Mathf.Clamp01(Mathf.Min(cutIn, 1f - cutIn) * 8f);
            float x = width - 270f + slide * 290f;
            DrawCharacter(CharacterArt.NaviCombo, new Rect(x, 400f, 250f, 250f));
            GUI.Label(new Rect(x, 655f, 250f, 40f), cutInCombo + " COMBO!", heading);
        }
    }

    static string JudgeText(Judge judge)
    {
        switch (judge)
        {
            case Judge.Perfect: return "Perfect!";
            case Judge.Good: return "Good";
            case Judge.AimMiss: return "狙いミス";
            case Judge.Overlooked: return "見逃し";
            case Judge.Early: return "早い";
            case Judge.Late: return "遅い";
            default: return "";
        }
    }

    void DrawCharacter(string name, Rect rect) => GUI.DrawTexture(rect, art.Texture(name), ScaleMode.ScaleToFit, true);

    void DrawRhythmResult(float width)
    {
        float x = width / 2f - 300f;
        float rate = rhythm.ScoreRate;
        string rank = rate >= 0.85f ? "ハイレベル" : rate >= 0.6f ? "平凡" : "やり直し";
        string navi = newBest ? CharacterArt.NaviBest
            : rate >= 0.85f ? CharacterArt.NaviHappy : rate >= 0.6f ? CharacterArt.NaviEven : CharacterArt.NaviSad;
        DrawCharacter(navi, new Rect(x - 260f, 200f, 300f, 400f));

        GUI.Label(new Rect(x, 50f, 600f, 110f), rank, big);
        GUI.Label(new Rect(x, 170f, 600f, 40f),
            "SCORE " + rhythm.Score + (newBest ? "  自己ベスト更新！" : "  ベスト " + best), heading);

        float error = rhythm.AverageTimingError * 1000f;
        string timing = !rhythm.TimingErrorReliable ? "測定できませんでした"
            : Mathf.Abs(error) < 5f ? "ほぼぴったり"
            : Mathf.Abs(error).ToString("0") + " ms " + (error > 0f ? "遅い" : "早い");
        GUI.Label(new Rect(x, 225f, 600f, 150f),
            "Perfect " + rhythm.Count(Judge.Perfect) + "   Good " + rhythm.Count(Judge.Good)
            + "   最大コンボ " + rhythm.MaxCombo
            + "\n狙いミス " + rhythm.Count(Judge.AimMiss) + "   見逃し " + rhythm.Count(Judge.Overlooked)
            + "   拍外れ " + rhythm.Strays
            + "\nタイミングの平均  " + timing, body);

        if (offsetApplied)
        {
            GUI.Label(new Rect(x, 385f, 600f, 40f), "補正しました（音の遅れ " + audioOffset.ToString("0") + " ms）", body);
        }
        else if (rhythm.TimingErrorReliable && Mathf.Abs(error) >= 5f
            && GUI.Button(new Rect(x + 150f, 385f, 300f, 40f), "このズレを補正する", button))
        {
            audioOffset = Mathf.Clamp(audioOffset + error, MinOffset, MaxOffset);
            offsetApplied = true;
            SaveSettings();
        }
    }
}
