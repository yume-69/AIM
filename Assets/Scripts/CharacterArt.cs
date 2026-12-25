using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// キャラクター画像。Assets/Resources/Characters/ に同じ名前のPNGがあればそれを使い、
/// なければ仮の顔を描いて使う。
/// </summary>
public class CharacterArt
{
    public const string TargetNormal = "target_normal", TargetCall = "target_call",
        TargetHit = "target_hit", TargetPose = "target_pose";
    public const string NaviNormal = "navi_normal", NaviCall = "navi_call", NaviCombo = "navi_combo",
        NaviHappy = "navi_happy", NaviEven = "navi_even", NaviSad = "navi_sad", NaviBest = "navi_best";

    readonly Dictionary<string, Texture2D> textures = new Dictionary<string, Texture2D>();
    readonly Dictionary<string, Sprite> sprites = new Dictionary<string, Sprite>();

    public Texture2D Texture(string name)
    {
        if (!textures.TryGetValue(name, out var texture))
        {
            texture = Resources.Load<Texture2D>("Characters/" + name);
            if (texture == null) texture = DrawPlaceholder(name);
            textures[name] = texture;
        }
        return texture;
    }

    /// <summary>高さ1の大きさのスプライト。</summary>
    public Sprite Sprite(string name)
    {
        if (!sprites.TryGetValue(name, out var sprite))
        {
            var texture = Texture(name);
            sprite = UnityEngine.Sprite.Create(texture, new Rect(0f, 0f, texture.width, texture.height),
                new Vector2(0.5f, 0.5f), texture.height);
            sprites[name] = sprite;
        }
        return sprite;
    }

    static Texture2D DrawPlaceholder(string name)
    {
        const int size = 256;
        var body = name.StartsWith("target") ? new Color(1f, 0.8f, 0.25f) : new Color(1f, 0.6f, 0.7f);
        bool closedEyes = name == TargetHit || name == TargetPose || name == NaviHappy || name == NaviBest || name == NaviCombo;
        bool openMouth = name == TargetCall || name == TargetHit || name == NaviCall || name == NaviCombo || name == NaviBest;
        float curve = name == NaviSad ? -1f : name == NaviEven ? 0f : 1f; // 口の曲がり

        var pixels = new Color[size * size];
        for (int py = 0; py < size; py++)
        for (int px = 0; px < size; px++)
        {
            // 中心が0、端が±1の座標 (上がプラス)
            float x = (px + 0.5f) / size * 2f - 1f, y = (py + 0.5f) / size * 2f - 1f;
            float r = Mathf.Sqrt(x * x + y * y);
            float ex = Mathf.Abs(x) - 0.35f;

            bool eye = closedEyes
                ? Mathf.Abs(ex) < 0.15f && Mathf.Abs(y - 0.25f + ex * ex * 5f) < 0.04f
                : ex * ex + (y - 0.2f) * (y - 0.2f) * 0.5f < 0.01f;
            bool mouth = openMouth
                ? x * x + (y + 0.3f) * (y + 0.3f) < 0.035f
                : Mathf.Abs(x) < 0.28f && Mathf.Abs(y + 0.35f - curve * (x * x * 2f - 0.08f)) < 0.035f;

            Color color = eye || mouth || r > 0.88f ? new Color(0.15f, 0.1f, 0.15f) : body;
            color.a = Mathf.Clamp01((0.99f - r) * size / 2f);
            pixels[py * size + px] = color;
        }

        var texture = new Texture2D(size, size, TextureFormat.RGBA32, true) { name = name, wrapMode = TextureWrapMode.Clamp };
        texture.SetPixels(pixels);
        texture.Apply();
        return texture;
    }
}
