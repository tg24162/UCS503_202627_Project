package expo.modules.receiptocr

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * PBKDF2-HMAC-SHA256 (RFC 8018) on the native side.
 *
 * The pure-JS implementation takes several seconds per hash on Hermes, which made
 * sign-up and login sluggish and limited the iteration count. HMAC here runs in
 * native code (Conscrypt), so a much higher iteration count stays well under a second.
 *
 * The password arrives as hex-encoded UTF-8 bytes (encoded in JS), and the PBKDF2 loop
 * is written out explicitly over [Mac] instead of using SecretKeyFactory. That way the
 * result is byte-identical to the JS fallback for every password, with no dependence
 * on how a JCA provider converts chars to bytes.
 */
class NativeCryptoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PrudenceCrypto")

    AsyncFunction("pbkdf2Sha256Async") { passwordHex: String, saltHex: String, iterations: Int, keyLength: Int ->
      require(iterations in 1..10_000_000) { "Invalid iteration count" }
      require(keyLength in 1..64) { "Invalid key length" }
      toHex(pbkdf2(fromHex(passwordHex), fromHex(saltHex), iterations, keyLength))
    }
  }

  private fun pbkdf2(password: ByteArray, salt: ByteArray, iterations: Int, keyLength: Int): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    // SecretKeySpec rejects an empty array. HMAC zero-pads keys to the block size, so an
    // empty key is equivalent to a single zero byte.
    mac.init(SecretKeySpec(if (password.isEmpty()) ByteArray(1) else password, "HmacSHA256"))
    val hLen = mac.macLength
    val blocks = (keyLength + hLen - 1) / hLen
    val out = ByteArray(blocks * hLen)
    for (i in 1..blocks) {
      mac.update(salt)
      mac.update(byteArrayOf((i ushr 24).toByte(), (i ushr 16).toByte(), (i ushr 8).toByte(), i.toByte()))
      var u = mac.doFinal()
      val t = u.copyOf()
      for (j in 2..iterations) {
        u = mac.doFinal(u)
        for (k in t.indices) t[k] = (t[k].toInt() xor u[k].toInt()).toByte()
      }
      System.arraycopy(t, 0, out, (i - 1) * hLen, hLen)
    }
    return out.copyOf(keyLength)
  }

  private fun fromHex(s: String): ByteArray {
    require(s.length % 2 == 0) { "Invalid hex" }
    return ByteArray(s.length / 2) { i -> s.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
  }

  private fun toHex(b: ByteArray): String {
    val sb = StringBuilder(b.size * 2)
    for (x in b) sb.append(String.format("%02x", x.toInt() and 0xff))
    return sb.toString()
  }
}
