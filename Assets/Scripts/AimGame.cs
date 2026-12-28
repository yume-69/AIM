using System.Collections.Generic;
using UnityEngine;

/// <summary>入力・描画・画面遷移。再生すると自動で起動するため、シーンへの配置は不要。</summary>
public partial class AimGame : MonoBehaviour
{
    enum State { Menu, Countdown, Playing, Paused, Result }

    const float CountdownSeconds = 3f;
    const float AxisPerCount = 0.05f;    // Input Managerの既定値でマウス1カウントあたりの軸の値
    const float DegreesPerCount = 0.07f; // 感度1.0での1カウントあたりの角度 (VALORANT相当)

    static readonly Color TargetColor = new Color(0.1f, 0.85f, 0.95f);
    static readonly Color TrackedColor = new Color(1f, 0.45f, 0.2f);
    static readonly Color AimAccent = new Color(0.3f, 0.9f, 1f);
    static readonly Color RhythmAccent = new Color(1f, 0.6f, 0.75f);

    State state = State.Menu;
    GameMode mode;
    AimSession session;
    float countdown;
    float yaw, pitch;
    int best;
    bool newBest;
    bool rhythmMenu; // メニューでリズムゲーム側を開いているか

    float sensitivity, fov, crosshair, volume;

    Camera cam;
    AudioSource audioSource;
    AudioClip hitSound, missSound;
    readonly List<Renderer> targetViews = new List<Renderer>();
    GUIStyle title, heading, body, big, button;

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Boot() => new GameObject("AimGame").AddComponent<AimGame>();

    void Awake()
    {
        sensitivity = PlayerPrefs.GetFloat("sensitivity", 0.4f);
        fov = PlayerPrefs.GetFloat("fov", 103f);
        crosshair = PlayerPrefs.GetFloat("crosshair", 8f);
        volume = PlayerPrefs.GetFloat("volume", 0.5f);
        audioOffset = PlayerPrefs.GetFloat("audioOffset", 60f);
        rhythmMenu = PlayerPrefs.GetInt("rhythmMenu", 0) == 1;

        QualitySettings.vSyncCount = 0; // 入力遅延を減らす
        Application.targetFrameRate = 240;

        BuildWorld();
        art = new CharacterArt();
        audioSource = gameObject.AddComponent<AudioSource>();
        hitSound = CreateBeep("Hit", 1100f, 0.07f);
        missSound = CreateBeep("Miss", 180f, 0.09f);
        SetCursor(false);
    }

    // ---------------- 進行 ----------------

    void Update()
    {
        // 横FOVを画面比に合わせて縦FOVへ変換
        cam.fieldOfView = Camera.HorizontalToVerticalFieldOfView(fov, cam.aspect);

        if (state == State.Countdown || state == State.Playing)
        {
            if (Input.GetKeyDown(KeyCode.Escape)) { Pause(); return; }
            Look();
        }

        if (state == State.Countdown)
        {
            countdown -= Time.deltaTime;
            if (countdown <= 0f)
            {
                state = State.Playing;
                if (rhythm != null) PlayMusic();
            }
        }
        else if (state == State.Playing && rhythm != null)
        {
            UpdateRhythm(cam.transform.forward);
        }
        else if (state == State.Playing)
        {
            Vector3 aim = cam.transform.forward;
            // 画面に見えている的で判定するため、的を動かす前に撃つ
            if (mode != GameMode.Tracking && Input.GetMouseButtonDown(0))
                audioSource.PlayOneShot(session.Shoot(aim) ? hitSound : missSound, volume);
            session.Tick(Time.deltaTime, aim);
            if (session.Finished) Finish();
        }

        UpdateTargetViews();
        UpdateRhythmViews();
    }

    void OnApplicationFocus(bool focused)
    {
        if (!focused && (state == State.Countdown || state == State.Playing)) Pause();
    }

    void StartGame(GameMode newMode)
    {
        mode = newMode;
        session = null;
        rhythm = null;
        if (mode == GameMode.Rhythm) StartRhythm();
        else session = new AimSession(mode, new System.Random());
        yaw = pitch = 0f;
        cam.transform.rotation = Quaternion.identity;
        BeginCountdown();
    }

    void BeginCountdown()
    {
        SaveSettings();
        countdown = CountdownSeconds;
        state = State.Countdown;
        SetCursor(true);
    }

    void Pause()
    {
        state = State.Paused;
        if (rhythm != null) PauseMusic();
        SetCursor(false);
    }

    void Finish()
    {
        state = State.Result;
        SetCursor(false);
        int score = rhythm != null ? rhythm.Score : session.Score;
        int previous = BestScore(mode);
        newBest = score > previous;
        best = Mathf.Max(previous, score);
        PlayerPrefs.SetInt("best_" + mode, best);
        PlayerPrefs.Save();
    }

    void BackToMenu()
    {
        SaveSettings();
        StopMusic();
        session = null;
        rhythm = null;
        state = State.Menu;
    }

    void Look()
    {
        float scale = sensitivity * DegreesPerCount / AxisPerCount;
        yaw += Input.GetAxisRaw("Mouse X") * scale;
        pitch = Mathf.Clamp(pitch - Input.GetAxisRaw("Mouse Y") * scale, -89f, 89f);
        cam.transform.rotation = Quaternion.Euler(pitch, yaw, 0f);
    }

    static int BestScore(GameMode m) => PlayerPrefs.GetInt("best_" + m, 0);

    static void SetCursor(bool locked)
    {
        Cursor.lockState = locked ? CursorLockMode.Locked : CursorLockMode.None;
        Cursor.visible = !locked;
    }

    void SaveSettings()
    {
        PlayerPrefs.SetFloat("sensitivity", sensitivity);
        PlayerPrefs.SetFloat("fov", fov);
        PlayerPrefs.SetFloat("crosshair", crosshair);
        PlayerPrefs.SetFloat("volume", volume);
        PlayerPrefs.SetFloat("audioOffset", audioOffset);
        PlayerPrefs.SetInt("rhythmMenu", rhythmMenu ? 1 : 0);
        PlayerPrefs.Save();
    }

    // ---------------- 3D空間と音 ----------------

    void BuildWorld()
    {
        // 開いているシーンに元からあるカメラとライトは使わない
        foreach (var c in Camera.allCameras) c.gameObject.SetActive(false);
        foreach (var l in FindObjectsByType<Light>(FindObjectsSortMode.None)) l.gameObject.SetActive(false);

        var cameraObject = new GameObject("Player Camera");
        cam = cameraObject.AddComponent<Camera>();
        cam.nearClipPlane = 0.05f;
        cam.clearFlags = CameraClearFlags.SolidColor;
        cam.backgroundColor = new Color(0.1f, 0.12f, 0.16f);
        cameraObject.AddComponent<AudioListener>();

        var sun = new GameObject("Light").AddComponent<Light>();
        sun.type = LightType.Directional;
        sun.transform.rotation = Quaternion.Euler(35f, 20f, 0f);
        RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
        RenderSettings.ambientLight = new Color(0.55f, 0.55f, 0.6f);

        var wall = new Color(0.27f, 0.3f, 0.37f);
        var side = new Color(0.2f, 0.23f, 0.29f);
        CreateBox("Back Wall", new Vector3(0f, 0f, 13f), new Vector3(24f, 10f, 1f), wall);
        CreateBox("Left Wall", new Vector3(-12f, 0f, 4f), new Vector3(1f, 10f, 20f), side);
        CreateBox("Right Wall", new Vector3(12f, 0f, 4f), new Vector3(1f, 10f, 20f), side);
        CreateBox("Floor", new Vector3(0f, -5f, 4f), new Vector3(24f, 1f, 20f), side);
    }

    static void CreateBox(string name, Vector3 position, Vector3 scale, Color color)
    {
        var view = CreateShape(PrimitiveType.Cube, name, color);
        view.transform.position = position;
        view.transform.localScale = scale;
    }

    static Renderer CreateShape(PrimitiveType type, string name, Color color)
    {
        var shape = GameObject.CreatePrimitive(type);
        shape.name = name;
        Destroy(shape.GetComponent<Collider>()); // 命中判定はAimSessionで計算する
        var view = shape.GetComponent<Renderer>();
        view.material.color = color;
        return view;
    }

    void UpdateTargetViews()
    {
        int count = session != null && state != State.Result ? session.Targets.Count : 0;
        while (targetViews.Count < count)
            targetViews.Add(CreateShape(PrimitiveType.Sphere, "Target", TargetColor));

        for (int i = 0; i < targetViews.Count; i++)
        {
            var view = targetViews[i];
            view.gameObject.SetActive(i < count);
            if (i >= count) continue;
            view.transform.position = session.Targets[i].Position;
            view.transform.localScale = Vector3.one * (session.Targets[i].Radius * 2f);
            view.material.color = session.OnTarget ? TrackedColor : TargetColor;
        }
    }

    static AudioClip CreateBeep(string name, float frequency, float seconds)
    {
        const int rate = 44100;
        var samples = new float[(int)(rate * seconds)];
        for (int i = 0; i < samples.Length; i++)
        {
            float fade = 1f - (float)i / samples.Length;
            samples[i] = Mathf.Sin(2f * Mathf.PI * frequency * i / rate) * fade * fade * 0.5f;
        }
        var clip = AudioClip.Create(name, samples.Length, 1, rate, false);
        clip.SetData(samples, 0);
        return clip;
    }

    // ---------------- UI ----------------

    void OnGUI()
    {
        if (title == null) CreateStyles();

        // 高さ720を基準に拡大縮小
        float scale = Screen.height / 720f;
        GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1f));
        float width = Screen.width / scale;

        if (state == State.Menu) DrawMenu(width);
        else if (state == State.Paused) DrawPause(width);
        else if (state == State.Result) DrawResult(width);
        else DrawHud(width);
    }

    void CreateStyles()
    {
        title = Style(56, FontStyle.Bold);
        big = Style(90, FontStyle.Bold);
        heading = Style(28, FontStyle.Bold);
        body = Style(20, FontStyle.Normal);
        button = new GUIStyle(GUI.skin.button) { fontSize = 22 };
    }

    static GUIStyle Style(int size, FontStyle fontStyle)
    {
        var style = new GUIStyle(GUI.skin.label)
        {
            fontSize = size,
            fontStyle = fontStyle,
            alignment = TextAnchor.MiddleCenter,
            wordWrap = false,
        };
        style.normal.textColor = Color.white;
        return style;
    }

    void DrawMenu(float width)
    {
        Dim(width);
        float x = width / 2f - 300f;
        GUI.Label(new Rect(x, 25f, 600f, 80f), "AIM TRAINER", title);

        if (MenuTab(new Rect(x, 115f, 295f, 50f), "エイム練習", !rhythmMenu, AimAccent)) SwitchMenu(false);
        if (MenuTab(new Rect(x + 305f, 115f, 295f, 50f), "リズムゲーム", rhythmMenu, RhythmAccent)) SwitchMenu(true);

        if (rhythmMenu)
        {
            DrawCharacter(CharacterArt.NaviNormal, new Rect(x + 210f, 175f, 180f, 150f));
            ModeButton(x, 335f, GameMode.Rhythm, "お手本を覚えて、拍に合わせて撃ち返す");
        }
        else
        {
            ModeButton(x, 185f, GameMode.Gridshot, "3つの的を素早く撃つ");
            ModeButton(x, 260f, GameMode.Flick, "一瞬だけ出る小さい的を狙う");
            ModeButton(x, 335f, GameMode.Tracking, "動く的に照準を合わせ続ける（クリック不要）");
        }

        DrawSettings(x, 430f, rhythmMenu);
        if (GUI.Button(new Rect(x + 200f, 655f, 200f, 44f), "終了", button)) Application.Quit();
    }

    /// <summary>選択中は色付きで表示する切り替えボタン。選択中でないものを押したらtrue。</summary>
    bool MenuTab(Rect rect, string label, bool selected, Color accent)
    {
        var previous = GUI.backgroundColor;
        GUI.backgroundColor = selected ? accent : Color.gray;
        bool clicked = GUI.Button(rect, label, button);
        GUI.backgroundColor = previous;
        if (selected) Fill(new Rect(rect.x, rect.yMax, rect.width, 4f), accent);
        return clicked && !selected;
    }

    void SwitchMenu(bool toRhythm)
    {
        rhythmMenu = toRhythm;
        SaveSettings();
    }

    void ModeButton(float x, float y, GameMode m, string help)
    {
        if (GUI.Button(new Rect(x, y, 600f, 42f), m + "    BEST " + BestScore(m), button)) StartGame(m);
        GUI.Label(new Rect(x, y + 42f, 600f, 28f), help, body);
    }

    void DrawSettings(float x, float y, bool showAudioOffset)
    {
        sensitivity = Slider(x, y, "感度", sensitivity, 0.05f, 3f, "0.00");
        fov = Slider(x, y + 40f, "視野角（横）", fov, 70f, 120f, "0");
        crosshair = Slider(x, y + 80f, "照準の大きさ", crosshair, 2f, 20f, "0");
        volume = Slider(x, y + 120f, "音量", volume, 0f, 1f, "0.00");
        if (showAudioOffset) audioOffset = Slider(x, y + 160f, "音の遅れ（ms）", audioOffset, MinOffset, MaxOffset, "0");
    }

    float Slider(float x, float y, string label, float value, float min, float max, string format)
    {
        GUI.Label(new Rect(x, y, 170f, 32f), label, body);
        value = GUI.HorizontalSlider(new Rect(x + 180f, y + 11f, 330f, 20f), value, min, max);
        GUI.Label(new Rect(x + 520f, y, 80f, 32f), value.ToString(format), body);
        return value;
    }

    void DrawPause(float width)
    {
        Dim(width);
        float x = width / 2f - 300f;
        GUI.Label(new Rect(x, 100f, 600f, 80f), "一時停止", title);
        DrawSettings(x, 230f, rhythm != null);
        if (GUI.Button(new Rect(x + 150f, 440f, 300f, 50f), "再開", button)) BeginCountdown();
        if (GUI.Button(new Rect(x + 150f, 505f, 300f, 50f), "メニューへ", button)) BackToMenu();
    }

    void DrawResult(float width)
    {
        Dim(width);
        float x = width / 2f - 300f;
        if (rhythm != null) DrawRhythmResult(width);
        else DrawAimResult(x);

        if (GUI.Button(new Rect(x + 150f, 450f, 300f, 50f), "もう一度", button)) StartGame(mode);
        else if (GUI.Button(new Rect(x + 150f, 515f, 300f, 50f), "メニューへ", button)) BackToMenu();
    }

    void DrawAimResult(float x)
    {
        GUI.Label(new Rect(x, 60f, 600f, 50f), mode.ToString(), heading);
        GUI.Label(new Rect(x, 115f, 600f, 110f), session.Score.ToString(), big);
        GUI.Label(new Rect(x, 230f, 600f, 40f), newBest ? "自己ベスト更新！" : "ベスト " + best, heading);

        string accuracy = (session.Accuracy * 100f).ToString("0.0") + "%";
        string details;
        if (mode == GameMode.Tracking)
        {
            details = "捕捉率  " + accuracy;
        }
        else
        {
            string label = mode == GameMode.Flick ? "平均反応時間" : "平均撃破間隔";
            details = "命中率  " + accuracy + "  (" + session.Hits + " / " + session.Shots + ")\n"
                + label + "  " + session.AverageMs.ToString("0") + " ms";
            if (mode == GameMode.Flick) details += "\n時間切れ  " + session.Expired;
        }
        GUI.Label(new Rect(x, 295f, 600f, 120f), details, body);
    }

    void DrawHud(float width)
    {
        float center = width / 2f;
        if (rhythm != null) DrawRhythmHud(width);
        else DrawAimHud(center);

        if (state == State.Countdown)
            GUI.Label(new Rect(center - 100f, 180f, 200f, 110f), Mathf.CeilToInt(countdown).ToString(), big);

        Fill(new Rect(center - crosshair, 359f, crosshair * 2f, 2f), Color.green);
        Fill(new Rect(center - 1f, 360f - crosshair, 2f, crosshair * 2f), Color.green);
    }

    void DrawAimHud(float center)
    {
        GUI.Label(new Rect(center - 350f, 15f, 200f, 40f), "SCORE " + session.Score, heading);
        GUI.Label(new Rect(center - 100f, 15f, 200f, 40f), session.TimeLeft.ToString("0.0"), heading);
        GUI.Label(new Rect(center + 150f, 15f, 200f, 40f), (session.Accuracy * 100f).ToString("0") + "%", heading);
    }

    static void Dim(float width) => Fill(new Rect(0f, 0f, width, 720f), new Color(0f, 0f, 0f, 0.6f));

    static void Fill(Rect rect, Color color)
    {
        var previous = GUI.color;
        GUI.color = color;
        GUI.DrawTexture(rect, Texture2D.whiteTexture);
        GUI.color = previous;
    }
}
