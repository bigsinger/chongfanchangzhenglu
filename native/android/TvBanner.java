import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.File;
import javax.imageio.ImageIO;

/** 仅由构建机 JDK 执行，按 Android TV 横幅布局打包项目已有的两张资源。 */
final class TvBanner {
    public static void main(String[] args) throws Exception {
        BufferedImage banner = new BufferedImage(320, 180, BufferedImage.TYPE_INT_RGB);
        Graphics2D canvas = banner.createGraphics();
        try {
            canvas.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            canvas.drawImage(ImageIO.read(new File(args[0], "loding.jpg")), -38, 0, 396, 180, null);
            canvas.drawImage(ImageIO.read(new File(args[0], "illustration-logp.png")), 25, 23, 270, 81, null);
        } finally {
            canvas.dispose();
        }
        File output = new File(args[1]);
        output.getParentFile().mkdirs();
        if (!ImageIO.write(banner, "png", output)) throw new IllegalStateException("无法写入电视横幅");
    }
}
