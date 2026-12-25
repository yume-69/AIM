using UnityEditor;
using UnityEngine;

/// <summary>キャラクター画像を、縦横比と透明部分を保つ設定で自動的に取り込む。</summary>
public class CharacterImport : AssetPostprocessor
{
    void OnPreprocessTexture()
    {
        if (!assetPath.StartsWith("Assets/Resources/Characters/")) return;
        var importer = (TextureImporter)assetImporter;
        importer.npotScale = TextureImporterNPOTScale.None;
        importer.alphaIsTransparency = true;
        importer.mipmapEnabled = true;
        importer.wrapMode = TextureWrapMode.Clamp;
    }
}
