import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;

/**
 * java ConvertPictures.java <source dir> <output dir>
 *
 * Turns every picture in the source dir into <output dir>/<name without extension>.jpg, the way
 * TBLD_forge's TbldPool does (JPEG quality 0.9, scaled down to at most 375 x 523), so the same source
 * file gives the same bytes. Files that already have an output are skipped. Failures are printed.
 */
public class ConvertPictures {
    public static void main(final String[] args) throws Exception {
        final Path in = Paths.get(args[0]), out = Paths.get(args[1]);
        Files.createDirectories(out);
        final List<Path> files;
        try (Stream<Path> s = Files.list(in)) {
            files = s.filter(Files::isRegularFile).toList();
        }
        final AtomicInteger done = new AtomicInteger(), failed = new AtomicInteger();
        files.parallelStream().forEach(src -> {
            final String name = src.getFileName().toString().replaceFirst("\\.[^.]+$", "");
            final Path dest = out.resolve(name + ".jpg");
            if (Files.exists(dest)) {
                return;
            }
            try {
                toJpeg(src, dest);
                done.incrementAndGet();
            } catch (final Exception | OutOfMemoryError e) {
                failed.incrementAndGet();
                System.out.println("FAILED " + src.getFileName() + ": " + e);
            }
        });
        System.out.println("converted " + done.get() + ", failed " + failed.get() + ", of " + files.size());
    }

    static void toJpeg(final Path src, final Path out) throws Exception {
        final BufferedImage in = ImageIO.read(src.toFile());
        if (in == null) {
            throw new Exception("not a picture");
        }
        final double scale = Math.min(1.0, Math.min(375.0 / Math.min(in.getWidth(), in.getHeight()), 523.0 / Math.max(in.getWidth(), in.getHeight())));
        final int w0 = (int) Math.round(in.getWidth() * scale), h0 = (int) Math.round(in.getHeight() * scale);
        final BufferedImage rgb = new BufferedImage(w0, h0, BufferedImage.TYPE_INT_RGB);
        final Graphics2D g = rgb.createGraphics();
        g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION, java.awt.RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.setRenderingHint(java.awt.RenderingHints.KEY_RENDERING, java.awt.RenderingHints.VALUE_RENDER_QUALITY);
        g.setColor(Color.BLACK);
        g.fillRect(0, 0, w0, h0);
        g.drawImage(in, 0, 0, w0, h0, null);
        g.dispose();
        final ImageWriter w = ImageIO.getImageWritersByFormatName("jpeg").next();
        final ImageWriteParam p = w.getDefaultWriteParam();
        p.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        p.setCompressionQuality(0.9f);
        final Path tmp = out.resolveSibling(out.getFileName() + ".tmp");
        try (OutputStream os = Files.newOutputStream(tmp); ImageOutputStream ios = ImageIO.createImageOutputStream(os)) {
            w.setOutput(ios);
            w.write(null, new IIOImage(rgb, null, null), p);
        } finally {
            w.dispose();
        }
        Files.move(tmp, out, StandardCopyOption.REPLACE_EXISTING);
    }
}
